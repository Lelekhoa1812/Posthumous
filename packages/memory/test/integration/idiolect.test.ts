import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST ?? process.env.NEON_POSTGRES_URL;
const runIntegration = !(process.env.CI && !testUrl);

if (runIntegration) {
  if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required");
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);
const ident = (n: string) => ({ issuer: "fixture", sub: `idl-${run}-${n}`, email: `${n}-${run}@example.test`, name: n });

describe.skipIf(!runIntegration)("idiolect persona_versions integration", () => {
  let closeDb: () => Promise<void>;
  let sql: typeof import("@posthumous/db").sql;
  let withActor: typeof import("@posthumous/db").withActor;
  let withOwner: typeof import("@posthumous/db").withOwner;
  let resolveAccount: typeof import("@posthumous/db").resolveAccount;
  let migrate: typeof import("@posthumous/db/migrate").migrate;
  let buildPersonaVersion: typeof import("../../src/idiolect").buildPersonaVersion;
  let approvePersonaVersionTx: typeof import("../../src/idiolect").approvePersonaVersionTx;
  let languageSpansFor: typeof import("../../src/idiolect").languageSpansFor;

  let owner: string;
  let ws: string;
  let subj: string;
  let assetId: string;
  let derivativeId: string;

  const epochOf = async (id: string) =>
    Number(
      (await withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", id).executeTakeFirstOrThrow()))
        .policy_epoch,
    );

  beforeAll(async () => {
    const db = await import("@posthumous/db");
    ({ closeDb, sql, withActor, withOwner, resolveAccount } = db);
    ({ migrate } = await import("@posthumous/db/migrate"));
    await migrate({ log: () => {} });
    ({ buildPersonaVersion, approvePersonaVersionTx, languageSpansFor } = await import("../../src/idiolect"));

    owner = await resolveAccount(ident("owner"));
    ws = await withActor({ accountId: owner }, async (tx) => {
      const r = await sql<{ id: string }>`select app.create_workspace(${`Idiolect ${run}`}) as id`.execute(tx);
      return r.rows[0]!.id;
    });

    subj = await withOwner(async (tx) => {
      const id = (
        await tx
          .insertInto("subjects")
          .values({ workspace_id: ws, display_name: `Fixture ${run}`, is_fixture: true, owner_account_id: owner })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      await tx
        .insertInto("memberships")
        .values({ workspace_id: ws, account_id: owner, subject_id: id, role: "SUBJECT", granted_by: owner })
        .execute();
      return id;
    });

    ({ assetId, derivativeId } = await withOwner(async (tx) => {
      const asset = await tx
        .insertInto("assets")
        .values({
          workspace_id: ws,
          subject_id: subj,
          uploader_id: owner,
          kind: "TEXT",
          source_origin: "FIXTURE",
          rights_assertion: "fixture",
          state: "APPROVED",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      const derivative = await tx
        .insertInto("derivatives")
        .values({
          workspace_id: ws,
          subject_id: subj,
          asset_id: asset.id,
          kind: "TEXT_EXTRACT",
          pipeline_version: "fixture-1",
          params_sha256: randomUUID().replace(/-/g, ""),
          status: "COMPLETE",
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      const lines = [
        "Well, you know, love, I mean this is how I talk, mate.",
        "Anyway, so mind you, I do say you know quite often you know.",
        "Well mate, you know, it's fine, you know, really you know.",
        "So anyway, love, I mean well, you know, that's me you know.",
        "Mind you, mate, well, you know, I mean so anyway love.",
      ];
      for (let i = 0; i < lines.length; i += 1) {
        await tx
          .insertInto("segments")
          .values({
            workspace_id: ws,
            subject_id: subj,
            derivative_id: derivative.id,
            asset_id: asset.id,
            seq: i + 1,
            kind: "PARAGRAPH",
            char_start: 0,
            char_end: lines[i]!.length,
            native_text: lines[i]!,
            language_spans: sql`${JSON.stringify(languageSpansFor("en", lines[i]!.length))}::jsonb`,
            attribution_state: "CONFIRMED",
            authored_by_subject: true,
            review_state: "APPROVED",
          })
          .execute();
      }
      return { assetId: asset.id, derivativeId: derivative.id };
    }));
  }, 180_000);

  afterAll(async () => {
    await closeDb?.();
  });

  it("builds DRAFT, approves with epoch bump, retires prior APPROVED", async () => {
    void assetId;
    void derivativeId;
    const e0 = await epochOf(subj);

    const built = await buildPersonaVersion({ workspaceId: ws, subjectId: subj }, { subjectId: subj, locale: "en-AU", relationshipScope: null });
    expect(built.styleProfile.sampleSegments).toBe(5);

    const draftRow = await withOwner((tx) =>
      tx.selectFrom("persona_versions").selectAll().where("id", "=", built.id).executeTakeFirstOrThrow(),
    );
    expect(draftRow.state).toBe("DRAFT");
    expect(draftRow.model_version).toBe("idiolect-v1");

    await withActor({ accountId: owner }, (tx) => approvePersonaVersionTx(tx, { workspaceId: ws, subjectId: subj, personaVersionId: built.id }));
    expect(await epochOf(subj)).toBe(e0 + 1);

    const approved = await withOwner((tx) =>
      tx.selectFrom("persona_versions").select("state").where("id", "=", built.id).executeTakeFirstOrThrow(),
    );
    expect(approved.state).toBe("APPROVED");

    const second = await buildPersonaVersion({ workspaceId: ws, subjectId: subj }, { subjectId: subj, locale: "en-AU", relationshipScope: null });
    const e1 = await epochOf(subj);
    await withActor({ accountId: owner }, (tx) => approvePersonaVersionTx(tx, { workspaceId: ws, subjectId: subj, personaVersionId: second.id }));
    expect(await epochOf(subj)).toBe(e1 + 1);

    const firstState = await withOwner((tx) =>
      tx.selectFrom("persona_versions").select("state").where("id", "=", built.id).executeTakeFirstOrThrow(),
    );
    expect(firstState.state).toBe("RETIRED");
  }, 120_000);
});