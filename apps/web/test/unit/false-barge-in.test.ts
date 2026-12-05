import { describe, expect, it } from "vitest";
import { isBackchannelOrNonSpeech, isNonSpeechTranscript } from "../../src/lib/talk/false-barge-in";

const EN_BACKCHANNELS = [
  "yeah",
  "yes",
  "yep",
  "yup",
  "uh-huh",
  "uh",
  "uhm",
  "um",
  "mm",
  "mmm",
  "mm-hm",
  "mm-hmm",
  "mhm",
  "hmm",
  "hm",
  "right",
  "okay",
  "ok",
  "sure",
  "oh",
  "ah",
  "wow",
  "really",
  "true",
  "nice",
  "cool",
  "I see.",
  "Got it!",
  "Yeah, right.",
  "Oh, okay…",
  "Uh huh.",
  "(chuckles) mm-hm",
];

const VI_BACKCHANNELS = [
  "ừ",
  "ừm",
  "ừh",
  "ờ",
  "dạ",
  "vâng",
  "ạ",
  "à",
  "ồ",
  "ôi",
  "đúng rồi",
  "vậy à",
  "thế à",
  "hay quá",
  "trời ơi",
  "Dạ, vâng.",
  "Dạ vâng ạ.",
  "Dạ, đúng rồi!",
  "Ừ, đúng rồi.",
  "Đúng rồi ạ.",
  "À, vậy à.",
  "Ồ, thế à.",
  "Ôi trời ơi!",
  "Ồ, hay quá!",
  "Vâng ạ.",
  "(cười) dạ",
  "ừm".normalize("NFD"),
  "dạ đúng rồi".normalize("NFD"),
];

const EN_INTERRUPTIONS = [
  "stop",
  "wait",
  "hold on",
  "no",
  "what year was that",
  "why did she move",
  "who was with him",
  "when did they arrive",
  "where was the shop",
  "how old was he",
  "really?",
  "yeah?",
  "okay, wait",
  "what's that",
  "yeah okay right",
  "yeah I wanted to ask",
  "tell me about Melbourne",
];

const VI_INTERRUPTIONS = [
  "dừng lại",
  "khoan đã",
  "đợi chút",
  "không phải",
  "sao vậy",
  "cái gì cơ",
  "ai nói thế",
  "ở đâu vậy",
  "vậy à?",
  "thế à?",
  "dạ không",
  "ừ, khoan",
  "dạ đúng rồi ạ",
  "kể về Hà Nội đi",
  "ừ nhưng mà",
  "trời",
];

describe("false barge-in transcript check", () => {
  it("treats empty text, punctuation and bracketed sound events as no words", () => {
    expect(isNonSpeechTranscript("")).toBe(true);
    expect(isNonSpeechTranscript("  ... ")).toBe(true);
    expect(isNonSpeechTranscript("(coughs)")).toBe(true);
    expect(isNonSpeechTranscript("[laughter] (door closes)")).toBe(true);
  });

  it("treats any spoken word as a real interruption for isNonSpeechTranscript, in English or Vietnamese", () => {
    expect(isNonSpeechTranscript("wait")).toBe(false);
    expect(isNonSpeechTranscript("(laughs) no, tell me about Hà Nội")).toBe(false);
    expect(isNonSpeechTranscript("ừ")).toBe(false);
  });

  it("treats non-speech transcripts as resumable in isBackchannelOrNonSpeech", () => {
    expect(isBackchannelOrNonSpeech("")).toBe(true);
    expect(isBackchannelOrNonSpeech("  ... ")).toBe(true);
    expect(isBackchannelOrNonSpeech("(coughs)", "en")).toBe(true);
    expect(isBackchannelOrNonSpeech("[laughter] (door closes)", "vi")).toBe(true);
    expect(isBackchannelOrNonSpeech("[inaudible?]", "en")).toBe(true);
  });

  it("recognises at least 20 English backchannels", () => {
    expect(EN_BACKCHANNELS.length).toBeGreaterThanOrEqual(20);
    for (const sample of EN_BACKCHANNELS) {
      expect(isBackchannelOrNonSpeech(sample, "en"), `EN backchannel: ${sample}`).toBe(true);
      expect(isBackchannelOrNonSpeech(sample), `default locale EN backchannel: ${sample}`).toBe(true);
    }
  });

  it("recognises at least 20 Vietnamese backchannels including NFD forms", () => {
    expect(VI_BACKCHANNELS.length).toBeGreaterThanOrEqual(20);
    for (const sample of VI_BACKCHANNELS) {
      expect(isBackchannelOrNonSpeech(sample, "vi"), `VI backchannel: ${sample}`).toBe(true);
      expect(isBackchannelOrNonSpeech(sample), `default locale VI backchannel: ${sample}`).toBe(true);
    }
  });

  it("rejects at least 10 English real interruptions and question forms", () => {
    expect(EN_INTERRUPTIONS.length).toBeGreaterThanOrEqual(10);
    for (const sample of EN_INTERRUPTIONS) {
      expect(isBackchannelOrNonSpeech(sample, "en"), `EN interruption: ${sample}`).toBe(false);
    }
  });

  it("rejects at least 10 Vietnamese real interruptions and question forms", () => {
    expect(VI_INTERRUPTIONS.length).toBeGreaterThanOrEqual(10);
    for (const sample of VI_INTERRUPTIONS) {
      expect(isBackchannelOrNonSpeech(sample, "vi"), `VI interruption: ${sample}`).toBe(false);
    }
  });
});
