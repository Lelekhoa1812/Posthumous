import { describe, expect, it } from "vitest";
import { compileSqlText } from "@posthumous/db";
import type { AnswerEnvelope } from "@posthumous/contracts";
import { narratorAmendSql } from "../../src/talk";

const envelope = { turnId: "01a29c4b-907a-7d81-bab9-66c7b2ad62f3", utterances: [] } as unknown as AnswerEnvelope;

describe("narratorAmendSql (ADR 0016 §12, quote first)", () => {
  const text = compileSqlText(
    narratorAmendSql({
      turnId: "01a29c4b-907a-7d81-bab9-66c7b2ad62f3",
      sessionId: "01a29c40-c85a-7dca-9b3a-37d9778652dd",
      utteranceCount: 2,
      envelope,
      speech: { locale: "vi", lines: [] },
    }),
  ).replace(/\s+/g, " ");

  it("replaces only the nested envelope, so committed suggestions stay", () => {
    // A committed turn stores { envelope, suggestions }; a bare envelope write would drop the suggestions.
    expect(text).toContain("set output_envelope = jsonb_set(output_envelope, '{envelope}', $1::jsonb)");
  });

  it("appends only once: the guard reads the nested envelope's utterance count on a committed turn", () => {
    expect(text).toContain("jsonb_array_length(output_envelope->'envelope'->'utterances') = $5");
    expect(text).toContain("state = 'COMMITTED'");
    expect(text).toContain("session_id = $4");
    expect(text).not.toContain("output_envelope->'utterances'");
  });
});
