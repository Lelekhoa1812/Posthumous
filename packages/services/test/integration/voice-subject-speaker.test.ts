import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Live test branch only. No voice provider is called: samples are inserted directly with speaker metrics,
// so no clone, transcription or synthesis runs.
const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);
const hasStorage = Boolean(process.env.AWS_ENDPOINT_URL_S3);

if (runIntegration) {
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}
if (runIntegration && !hasStorage && !process.env.CI) throw new Error("AWS_ENDPOINT_URL_S3 required");

const run = randomUUID().slice(0, 8);

describe.skipIf(!runIntegration)("subject speaker choice on a voice sample (test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let keeper: string;
  let outsider: string;
  let subjectId: string;
  let workspaceId: string;

  const epochOf = async () =>
    Number(
      (
        await db.withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow())
      ).policy_epoch,
    );

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    keeper = await helpers.fixtureAccount(helpers.fixtureIdent("speaker-keeper", run));
    outsider = await helpers.fixtureAccount(helpers.fixtureIdent("speaker-outsider", run));
    const memorial = await services.createMemorial(
      { accountId: keeper },
      { displayName: "Speaker fixture", locale: "en", kind: "deceased", deathConfirmed: true, adultConfirmed: true },
    );
    subjectId = memorial.subjectId;
    const row = await db.withOwner((tx) =>
      tx.selectFrom("subjects").select(["workspace_id"]).where("id", "=", subjectId).executeTakeFirstOrThrow(),
    );
    workspaceId = row.workspace_id;
    // Voice consent (ADR 0007) is a precondition for any sample action. Recording the terms is not a provider call.
    await services.confirmVoiceTerms({ accountId: keeper }, { subjectId, termsVersion: "voice-terms-2026-12" });
  }, 120_000);

  afterAll(async () => {
    await db?.closeDb();
  });

  /** Inserts an accepted two-voice take directly. The keeper is the uploader, so RLS allows the insert. */
  async function insertTwoVoiceSample(): Promise<string> {
    const id = randomUUID();
    await db.withActor({ accountId: keeper }, (tx) =>
      tx
        .insertInto("voice_samples")
        .values({
          id,
          workspace_id: workspaceId,
          subject_id: subjectId,
          uploaded_by: keeper,
          source: "RECORDED",
          object_key: `test/voice-subject-speaker/${id}.wav`,
          sha256: randomUUID().replace(/-/g, "").padEnd(64, "0"),
          bytes: "48000",
          duration_ms: 12000,
          sample_rate: 24000,
          metrics: {
            metrics: {
              durationMs: 12000,
              activeSpeechMs: 11000,
              speechRatio: 0.92,
              rmsDbfs: -20,
              peakDbfs: -3,
              clipRatio: 0,
              dcOffset: 0,
              snrDb: 30,
              longestSilenceMs: 400,
              sampleRate: 24000,
            },
            verdict: "accept",
            reasons: [],
            speakers: [
              { speaker: "SPEAKER_00", startMs: 0, endMs: 9000 },
              { speaker: "SPEAKER_01", startMs: 9000, endMs: 12000 },
            ],
          },
          status: "ACCEPTED",
        })
        .execute(),
    );
    return id;
  }

  it("sets a known speaker, lists speakers in order of first appearance, and bumps the epoch", async () => {
    const sampleId = await insertTwoVoiceSample();
    const before = await epochOf();
    const updated = await services.setSubjectSpeaker({ accountId: keeper }, { sampleId, speaker: "SPEAKER_01" });
    expect(updated.subjectSpeaker).toBe("SPEAKER_01");
    expect(updated.speakers).toEqual([
      { label: "SPEAKER_00", speechMs: 9000, firstStartMs: 0 },
      { label: "SPEAKER_01", speechMs: 3000, firstStartMs: 9000 },
    ]);
    expect(updated.needsSubjectChoice).toBe(true);
    expect(await epochOf()).toBeGreaterThan(before);
  });

  it.skipIf(!hasStorage)("plays a few seconds of one voice from the keeper's own take, and only for that take's voices", async () => {
    const sampleId = await insertTwoVoiceSample();
    const storage = await import("@posthumous/storage");
    const voice = await import("@posthumous/voice");
    const rate = 24_000;
    const tone = new Float32Array(rate * 12);
    for (let i = 0; i < tone.length; i += 1) tone[i] = 0.1 * Math.sin((2 * Math.PI * 220 * i) / rate);
    await storage.putObjectBytes({ key: `test/voice-subject-speaker/${sampleId}.wav`, bytes: voice.encodeWav(tone, rate), contentType: "audio/wav" });
    const clip = await services.speakerClip({ accountId: keeper }, { sampleId, speaker: "SPEAKER_01" });
    expect(clip.mime).toBe("audio/wav");
    const parsed = voice.parseWav(clip.bytes, { minMs: 1000, maxMs: 20_000, minRate: 8000, maxChannels: 1 });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(Math.round((parsed.wav.samples.length / parsed.wav.sampleRate) * 1000)).toBe(3000);
    await expect(services.speakerClip({ accountId: keeper }, { sampleId, speaker: "SPEAKER_09" })).rejects.toThrow("speaker_unknown");
    await expect(services.speakerClip({ accountId: outsider }, { sampleId, speaker: "SPEAKER_00" })).rejects.toThrow();
  });

  it("rejects a label that is not in the take, and leaves the choice unchanged", async () => {
    const sampleId = await insertTwoVoiceSample();
    await expect(services.setSubjectSpeaker({ accountId: keeper }, { sampleId, speaker: "SPEAKER_09" })).rejects.toThrow("speaker_unknown");
    const overview = await services.getVoiceOverview({ accountId: keeper }, { subjectId });
    expect(overview.samples.find((s) => s.id === sampleId)?.subjectSpeaker).toBeNull();
  });

  it("clears the choice with null (not sure) and bumps the epoch again", async () => {
    const sampleId = await insertTwoVoiceSample();
    await services.setSubjectSpeaker({ accountId: keeper }, { sampleId, speaker: "SPEAKER_00" });
    const before = await epochOf();
    const cleared = await services.setSubjectSpeaker({ accountId: keeper }, { sampleId, speaker: null });
    expect(cleared.subjectSpeaker).toBeNull();
    expect(await epochOf()).toBeGreaterThan(before);
  });

  it("refuses a sample that is missing or deleted", async () => {
    await expect(services.setSubjectSpeaker({ accountId: keeper }, { sampleId: randomUUID(), speaker: null })).rejects.toThrow("sample_not_found");
    const sampleId = await insertTwoVoiceSample();
    await services.deleteVoiceSample({ accountId: keeper }, { sampleId });
    await expect(services.setSubjectSpeaker({ accountId: keeper }, { sampleId, speaker: "SPEAKER_00" })).rejects.toThrow("sample_not_found");
  });

  it("refuses an account with no membership on the subject", async () => {
    const sampleId = await insertTwoVoiceSample();
    await expect(services.setSubjectSpeaker({ accountId: outsider }, { sampleId, speaker: "SPEAKER_00" })).rejects.toThrow();
  });
});
