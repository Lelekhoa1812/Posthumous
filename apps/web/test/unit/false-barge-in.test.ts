import { describe, expect, it } from "vitest";
import { isNonSpeechTranscript } from "../../src/lib/talk/false-barge-in";

describe("false barge-in transcript check", () => {
  it("treats empty text, punctuation and bracketed sound events as no words", () => {
    expect(isNonSpeechTranscript("")).toBe(true);
    expect(isNonSpeechTranscript("  ... ")).toBe(true);
    expect(isNonSpeechTranscript("(coughs)")).toBe(true);
    expect(isNonSpeechTranscript("[laughter] (door closes)")).toBe(true);
  });

  it("treats any spoken word as a real interruption, in English or Vietnamese", () => {
    expect(isNonSpeechTranscript("wait")).toBe(false);
    expect(isNonSpeechTranscript("(laughs) no, tell me about Hà Nội")).toBe(false);
    expect(isNonSpeechTranscript("ừ")).toBe(false);
  });
});
