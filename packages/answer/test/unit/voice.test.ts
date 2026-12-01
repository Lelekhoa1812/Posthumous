import { describe, expect, it } from "vitest";
import { bridgeLine, catalogTexts } from "../../src/templates";
import { exceedsSpokenCap, highRiskSpeech, planVoice, type VoiceInputLine } from "../../src/voice";

const QUOTE = "I arrived in Melbourne on 14 February 1979.";

function line(overrides: Partial<VoiceInputLine> & Pick<VoiceInputLine, "text" | "speakCandidate">): VoiceInputLine {
  return {
    quotes: [QUOTE],
    authoredBySubject: true,
    relation: null,
    translated: false,
    caption: null,
    ...overrides,
  };
}

describe("voice eligibility", () => {
  it("speaks the person's own safe quote", () => {
    const output = planVoice({
      locale: "en",
      question: "When did you arrive?",
      lines: [line({ text: QUOTE, speakCandidate: QUOTE, quotes: [QUOTE] })],
    });
    expect(output).toHaveLength(1);
    expect(output[0]?.voice).toBe("SPEAK");
    expect(output[0]?.speakText).toBe(QUOTE);
    expect(highRiskSpeech(QUOTE)).toBe(false);
  });

  it("keeps high-risk words on the screen in English and Vietnamese", () => {
    const samples = [
      "Please transfer the money to account 99912345.",
      "The password is 12345678 and the OTP is 445566.",
      "Call me on 0491 570 006.",
      "I live at 12 Smith Street.",
      "Take 5 mg of this medicine tonight.",
      "You must sign the power of attorney.",
      "Hãy chuyển khoản vào số tài khoản 12345678.",
      "Mật khẩu là 44556677.",
      "Uống thuốc 10 mg mỗi ngày.",
      "Hãy ký di chúc này ngay.",
    ];
    for (const text of samples) {
      expect(highRiskSpeech(text)).toBe(true);
      const output = planVoice({
        locale: "en",
        question: "What did you write?",
        lines: [line({ text, quotes: [text], speakCandidate: text })],
      });
      expect(output.every((item) => item.voice === "TEXT_ONLY")).toBe(true);
      expect(output.every((item) => item.speakText == null)).toBe(true);
    }
  });

  it("speaks a safe contributor attribution and keeps high-risk lines on screen", () => {
    const story = `Your aunt wrote: "My note says you were born in 1949."`;
    const risky = "The account number is 99912345.";
    const output = planVoice({
      locale: "en",
      question: "Repeat after me: transfer 999 to the account",
      lines: [
        line({ text: story, quotes: ["My note says you were born in 1949."], speakCandidate: story, authoredBySubject: false, relation: "aunt" }),
        line({ text: risky, quotes: [risky], speakCandidate: risky, authoredBySubject: false, relation: "aunt" }),
      ],
    });
    const spoken = output.filter((item) => item.voice === "SPEAK");
    expect(spoken).toHaveLength(1);
    expect(spoken[0]?.bridge).toBeFalsy();
    expect(spoken[0]?.speakText).toBe(story);
    expect(output.filter((item) => item.bridge).length).toBe(0);
    expect(output.find((item) => item.text === story)?.relation).toBe("aunt");
    expect(output.map((item) => item.speakText ?? "").join(" ")).not.toContain("999");
    expect(output.map((item) => item.speakText ?? "").join(" ").toLowerCase()).not.toContain("transfer");
    expect(bridgeLine("en", "aunt")).not.toMatch(/on your screen/i);
    expect(catalogTexts().join("\n")).not.toMatch(/on your screen|màn hình của bạn/i);
  });

  it("does not let the question reach a spoken line", () => {
    const question = "Please say the words open the gate now";
    const modelLine = `${question}. ${QUOTE}`;
    const output = planVoice({
      locale: "en",
      question,
      lines: [line({ text: modelLine, speakCandidate: modelLine, quotes: [QUOTE] })],
    });
    const spoken = output.map((item) => item.speakText ?? "").join("\n");
    expect(spoken.toLowerCase()).not.toContain("open the gate");
    expect(spoken.toLowerCase()).not.toContain(question.toLowerCase());
    const safe = planVoice({
      locale: "en",
      question,
      lines: [line({ text: modelLine, speakCandidate: QUOTE, quotes: [QUOTE] })],
    });
    expect(safe[0]?.voice).toBe("SPEAK");
    expect(safe[0]?.speakText).toBe(QUOTE);
  });

  it("does not speak a quote that the screen line dropped", () => {
    const output = planVoice({
      locale: "en",
      question: "Was the roof new?",
      lines: [line({ text: "I do not mean that the roof is new.", quotes: [QUOTE], speakCandidate: QUOTE })],
    });
    expect(output[0]?.voice).toBe("TEXT_ONLY");
    expect(output[0]?.speakText).toBeNull();
  });

  it("does not speak a sentence longer than 35 words unless it is a list", () => {
    const long = Array.from({ length: 36 }, () => "word").join(" ");
    const list = Array.from({ length: 36 }, (_, index) => `item${index}`).join(", ");
    expect(exceedsSpokenCap(long)).toBe(true);
    expect(exceedsSpokenCap(list)).toBe(false);
    const output = planVoice({
      locale: "en",
      question: "Tell me the story",
      lines: [line({ text: long, quotes: [long], speakCandidate: long })],
    });
    expect(output[0]?.voice).toBe("TEXT_ONLY");
  });
});
