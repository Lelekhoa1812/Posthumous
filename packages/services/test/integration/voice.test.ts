import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const hasVoiceKeys = Boolean(process.env.FISH_AUDIO_API_KEY_1 && process.env.ELEVENLABS_API_KEY_1);
const runIntegration = Boolean(testUrl && hasVoiceKeys && process.env.AWS_ACCESS_KEY_ID);

if (runIntegration) {
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);

/** Public-voice speech from the Fish free model stands in for a person's recordings. Nine passages clear the 137 s clone minimum (ADR 0011 cut + hold). */
const SAMPLE_TEXTS = [
  "Every morning I walk down to the market before the heat arrives. The vendors know me by now, and we talk about the weather, the price of fish, and whose grandchildren have come home for the holidays. I buy the same greens, the same rice, and a little fruit if it looks good. On the way home I stop at the corner and watch the buses. The walk takes me past the school, and I can hear the children before I see them.",
  "When the rain starts in the afternoon, I sit by the window with a cup of tea and listen to it on the roof. It reminds me of the house where I grew up, with the big tree in the yard and the dog that never stopped barking. I leave the window open a little so the room smells like wet earth. If the rain lasts, I read the same old book and do not mind the time. The street goes quiet, and that quiet is the part I like best.",
  "On Sundays the whole family used to come over for lunch. Someone always brought too much food, the children ran around the garden, and we argued happily about football until it was time for everyone to go home. I set the table the night before so the morning stayed calm. There was always one chair that wobbled, and nobody would let me throw it out. After they left I washed the plates slowly and kept the radio on.",
  "I learned to cook from my mother, who never measured anything. A handful of this, a pinch of that, and taste it again before it goes on the table. I still cook that way, and nobody has complained yet. The soup needs a long simmer, and the bread needs to cool before you cut it. I talk to myself while I stir, the same way she did. When the kitchen smells right, I know the meal is ready.",
  "My father kept a small notebook in his shirt pocket for forty years. He wrote down the price of rice, the names of new neighbours, and the dates the mango tree flowered. When he died we found a whole shelf of them, tied with string and sorted by year. Reading them is like hearing him talk again, slow and careful, never wasting a word. Some pages only say that it rained. Others tell a whole story in three lines.",
  "The first time I saw the sea I was nine years old, and I thought it was a kind of sky that had fallen down. My uncle laughed and pushed me into the waves, and I came up coughing and happy. We ate grilled squid on the sand and slept in the back of a borrowed truck. I still remember the smell of salt on my skin the next morning. Every holiday after that, I asked to go back to the same beach.",
  "If you ever feel lost, go for a long walk and do not look at your phone. Look at the trees, the people, the shops opening their doors. Most of the time the answer is waiting for you somewhere along the way. I take the long road by the river when I need to think. The water moves whether I am worried or not, and that helps. I come home with dusty shoes and a clearer head.",
  "Every autumn we swept the dry leaves from the courtyard and piled them beside the low brick wall before the wind scattered them back across the tiles. My sister always brought out a basket of sweet potatoes and we sat on the low stools peeling them while the afternoon light faded behind the rooftops. Nobody hurried through those evenings, because the year felt wide and steady. Even now, the crisp smell of October brings back the sound of the bamboo broom.",
  "In the small workshop behind our house there was a wooden bench scarred with years of saw marks and varnish rings. Whenever a bicycle chain slipped or a wooden stool came loose, everyone knew to carry it straight to the back door. I spent hours watching how patiently a bent hinge could be coaxed back into line with nothing more than a brass hammer and a quiet hand. Good work never shouted for attention; it simply held together when you needed it.",
];

async function fishWav(text: string): Promise<Uint8Array> {
  const res = await fetch("https://api.fish.audio/v1/tts", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.FISH_AUDIO_API_KEY_2 ?? process.env.FISH_AUDIO_API_KEY_1}`, "content-type": "application/json", model: "s2.1-pro-free" },
    body: JSON.stringify({ text, format: "wav", sample_rate: 24000, normalize: true, latency: "normal" }),
  });
  if (!res.ok) throw new Error(`fixture synthesis failed with ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

describe.skipIf(!runIntegration)("voice services against live providers (test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let storage: typeof import("@posthumous/storage");
  let owner: string;
  let stranger: string;
  let workspaceId: string;
  let subjectId: string;
  let livingSubjectId: string;
  const objectKeys: string[] = [];

  beforeAll(async () => {
    const helpers = await import("./helpers");
    const voice = await import("@posthumous/voice");
    db = await import("@posthumous/db");
    storage = await import("@posthumous/storage");
    services = await import("../../src/index");
    services.configureVoiceRuntimeForTests({ state: new voice.MemoryKeyStateStore() });
    owner = await helpers.fixtureAccount(helpers.fixtureIdent("voice-owner", run));
    stranger = await helpers.fixtureAccount(helpers.fixtureIdent("voice-stranger", run));
    helpers.installStepUpMock();
    await helpers.grantStepUp(owner);
    await helpers.grantStepUp(stranger);
    await helpers.attestAdult(owner);
    await helpers.attestAdult(stranger);
    const ws = await services.createWorkspace({ accountId: owner }, { name: `Voice ${run}` });
    workspaceId = ws.id;
    subjectId = (await services.createSubject({ accountId: owner }, { workspaceId, displayName: "Fixture parent", locale: "en" })).id;
    livingSubjectId = (await services.createSubject({ accountId: owner }, { workspaceId, displayName: "Fixture living", locale: "en" })).id;
  });

  afterAll(async () => {
    services?.configureVoiceRuntimeForTests({});
    for (const key of objectKeys) await storage.deleteObjectWithReceipt({ key }).catch(() => undefined);
    await db?.closeDb();
  });

  it("refuses the posthumous path when death is not attested", async () => {
    await expect(
      services.openPosthumousMemorial({ accountId: owner }, { subjectId: livingSubjectId, termsVersion: "posthumous-terms-2026-12", includeVoice: true }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("opens a memorial for a deceased person on the owner's terms confirmation", async () => {
    await expect(services.attestDeath({ accountId: stranger }, { subjectId })).rejects.toMatchObject({ code: "not_found" });
    const attested = await services.attestDeath({ accountId: owner }, { subjectId });
    expect(attested.lifecycleState).toBe("DRAFT");
    const opened = await services.openPosthumousMemorial(
      { accountId: owner },
      { subjectId, termsVersion: "posthumous-terms-2026-12", includeVoice: true },
    );
    expect(opened.lifecycleState).toBe("ACTIVE_MEMORIAL");
    expect(opened.policyEpoch).toBeGreaterThan(attested.policyEpoch);
    const overview = await services.getVoiceOverview({ accountId: owner }, { subjectId });
    expect(overview).toMatchObject({ deceasedAttested: true, voiceTermsAccepted: true, posthumousTermsAccepted: true, canManage: true });
  });

  it("rejects bad audio without storing it and stores clean samples with transcripts", async () => {
    const junk = await services.addVoiceSample({ accountId: owner }, { subjectId, source: "UPLOADED" }, new TextEncoder().encode("not a wav file"));
    expect(junk).toMatchObject({ id: null, status: "REJECTED", verdict: "reject", reasons: ["wav_not_riff"] });

    const { buildTestWav } = await import("@posthumous/voice");
    const faint = new Float32Array(24000 * 12);
    for (let i = 0; i < faint.length; i += 1) faint[i] = Math.sin((2 * Math.PI * 220 * i) / 24000) * 0.0005;
    const hum = buildTestWav({ samples: faint, sampleRate: 24000 });
    const quiet = await services.addVoiceSample({ accountId: owner }, { subjectId, source: "RECORDED" }, hum);
    expect(quiet.status).toBe("REJECTED");
    expect(quiet.reasons.length).toBeGreaterThan(0);

    let first: Uint8Array | null = null;
    for (const text of SAMPLE_TEXTS) {
      const wav = await fishWav(text);
      first ??= wav;
      const sample = await services.addVoiceSample({ accountId: owner }, { subjectId, source: "RECORDED" }, wav);
      expect(sample.status).toBe("ACCEPTED");
      expect(sample.transcriptLanguage).toBe("en");
    }
    const rows = await db.withOwner((tx) =>
      tx.selectFrom("voice_samples").select(["object_key", "transcript"]).where("subject_id", "=", subjectId).execute(),
    );
    objectKeys.push(...rows.map((r) => r.object_key));
    expect(rows).toHaveLength(SAMPLE_TEXTS.length);
    expect(rows.every((r) => (r.transcript ?? "").length > 40)).toBe(true);

    await expect(
      services.addVoiceSample({ accountId: owner }, { subjectId, source: "UPLOADED" }, first!),
    ).rejects.toMatchObject({ code: "conflict", message: "sample_duplicate" });

    await expect(
      services.addVoiceSample({ accountId: stranger }, { subjectId, source: "RECORDED" }, first!),
    ).rejects.toMatchObject({ code: "not_found" });
  }, 300_000);

  it.skipIf(!process.env.FISH_AUDIO_MEMORIAL_KEY_INDEXES?.trim())("clones, passes the round-trip gate, previews, activates and deletes at the provider", async () => {
    const replica = await services.createVoiceReplica({ accountId: owner }, { subjectId, displayName: "Fixture voice", language: "en" });
    if (replica.state !== "APPROVED") throw new Error(`voice did not pass: ${replica.failureCode} ${JSON.stringify(replica.quality)}`);
    expect(replica.provider).toBe("fish_audio");
    // `pass` needs a measured speaker likeness too (ADR 0011 amendment); with no held-out likeness it stays false while the voice is still APPROVED.
    expect(replica.quality?.pass).toBe(false);
    expect(replica.quality?.roundTripPass).toBe(true);
    expect(replica.quality?.meanTokenErrorRate).toBeLessThanOrEqual(0.1);
    expect(replica.quality?.spokenLanguages).toEqual(["en"]);
    expect(replica.quality?.speakerCriterion).toBe("not_measured");
    expect(replica.quality?.flags).toContain("similarity_unmeasured");
    expect(replica.quality?.probes.length).toBeGreaterThan(3);

    const preview = await services.previewVoice({ accountId: owner }, { replicaId: replica.id, previewId: "greeting", language: "en" });
    expect(preview.aiLabel).toBe(true);
    expect(preview.bytes.byteLength).toBeGreaterThan(2000);
    expect(preview.mime).toBe("audio/wav");

    const heard = await services.getVoiceCutPlayback({ accountId: owner }, { replicaId: replica.id });
    const accepted = await services.acceptVoiceCut({ accountId: owner }, { replicaId: replica.id, token: heard.acceptToken ?? "" });
    expect(accepted.quality?.cut?.acceptedBy).toBe(owner);

    await expect(services.activateVoice({ accountId: owner }, { replicaId: replica.id })).rejects.toMatchObject({
      message: "activation_blocked",
      reasons: ["speaker_not_measured"],
    });

    const stored = await db.withOwner((tx) =>
      tx.selectFrom("replicas").select("opaque_provider_ref").where("id", "=", replica.id).executeTakeFirstOrThrow(),
    );
    const { parseVoiceRef } = await import("@posthumous/voice");
    const ref = parseVoiceRef(stored.opaque_provider_ref ?? "");
    expect(ref).not.toBeNull();

    const deleted = await services.deleteVoice({ accountId: owner }, { replicaId: replica.id });
    expect(deleted.state).toBe("DELETED");

    if (ref?.provider === "fish_audio") {
      const { loadSpeechKeys } = await import("@posthumous/voice");
      const key = loadSpeechKeys("fish_audio", process.env).find((k) => k.fp === ref.keyFp)!;
      const gone = await fetch(`https://api.fish.audio/model/${ref.voiceId}`, { headers: { Authorization: `Bearer ${key.secret}` } });
      expect(gone.status).toBe(404);
    }

    const usage = await db.withOwner((tx) =>
      tx.selectFrom("speech_usage").select(["feature", "status"]).where("workspace_id", "=", workspaceId).execute(),
    );
    const features = new Set(usage.map((u) => u.feature));
    for (const f of ["stt_batch", "voice_clone", "tts", "voice_delete"]) expect(features.has(f)).toBe(true);
  }, 420_000);
});
