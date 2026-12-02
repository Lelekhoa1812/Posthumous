import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceError } from "../../src/errors";
import { configureVoiceRuntimeForTests, createVoiceReplica } from "../../src/voice";

// Named mock: the speaker model cannot be loaded in this test, so the verifier is unavailable.
vi.mock("../../src/voice-speaker", () => ({
  ensureSpeakerVerifier: async () => undefined,
}));

const SUBJECT = "11111111-1111-4111-8111-111111111111";

describe("V3-16 speaker verifier gate on voice creation", () => {
  beforeEach(() => {
    configureVoiceRuntimeForTests({});
  });

  it("refuses to create a voice when the speaker verifier is unavailable, before any database work", async () => {
    // An empty actor would fail inside withActor. The gate must refuse first, so the actor is never read.
    const actor = {} as never;
    const attempt = createVoiceReplica(actor, { subjectId: SUBJECT, displayName: "Test person", language: "en" });
    await expect(attempt).rejects.toBeInstanceOf(ServiceError);
    await expect(attempt).rejects.toThrow("speaker_verifier_unavailable");
  });
});
