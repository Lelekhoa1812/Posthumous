import { describe, expect, it } from "vitest";
import { holdAction, inBargeInBackoff, repairRoute } from "../../src/lib/talk/false-barge-in";
import {
  isBackchannelOrNonSpeech,
  isDecisiveInterruption,
  isNonSpeechTranscript,
  isPauseCommand,
  isIdleAcknowledgement,
  isPoliteDecline,
  pauseCommandTarget,
  isPresenceCheck,
  isThanks,
  isMisunderstandingComplaint,
  isRepeatRequest,
  isResumeCommand,
} from "../../src/lib/talk/false-barge-in";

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
  // Acknowledgements a listener says over a memory (Vapi's default acknowledgementPhrases plus sympathetic replies).
  "yeah okay right",
  "I understand.",
  "I hear you.",
  "I’m listening.",
  "I'm with you",
  "I got it",
  "alright",
  "understood",
  "gotcha",
  "mhmm",
  "Oh no.",
  "Oh no…",
  "Oh, my god.",
  "Oh dear.",
  "How sad.",
  "That's lovely.",
  "Bless her.",
  "of course",
  "Yeah, I hear you.",
  "aww",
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
  "dạ đúng rồi ạ",
  "Con hiểu rồi.",
  "Dạ, cháu hiểu rồi ạ.",
  "Thương quá.",
  "Tội nghiệp.",
  "Phải rồi.",
  "Vậy hả.",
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
  "yeah I wanted to ask",
  "oh no, stop",
  "yeah but",
  "actually",
  "nope",
  "I hear you but why",
  "I understand, what happened next",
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
  "kể về Hà Nội đi",
  "nhưng mà",
  "con hiểu rồi nhưng sao",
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

describe("isDecisiveInterruption for fast partial barge-in confirmation", () => {
  it("returns false for empty text, non-speech and bracketed events", () => {
    for (const sample of ["", "   ", "...", "?", "(coughs)", "[laughter] (door closes)", "[inaudible?]"]) {
      expect(isDecisiveInterruption(sample, "en"), `EN non-speech: ${sample}`).toBe(false);
      expect(isDecisiveInterruption(sample, "vi"), `VI non-speech: ${sample}`).toBe(false);
    }
  });

  it("returns false for pure English and Vietnamese backchannels", () => {
    for (const sample of EN_BACKCHANNELS) {
      expect(isDecisiveInterruption(sample, "en"), `EN backchannel: ${sample}`).toBe(false);
      expect(isDecisiveInterruption(sample), `default locale EN backchannel: ${sample}`).toBe(false);
    }
    for (const sample of VI_BACKCHANNELS) {
      expect(isDecisiveInterruption(sample, "vi"), `VI backchannel: ${sample}`).toBe(false);
      expect(isDecisiveInterruption(sample), `default locale VI backchannel: ${sample}`).toBe(false);
    }
  });

  it("returns false for a single non-stop content word or repeated backchannels", () => {
    expect(isDecisiveInterruption("tell", "en")).toBe(false);
    expect(isDecisiveInterruption("yeah tell", "en")).toBe(false);
    expect(isDecisiveInterruption("yeah okay right", "en")).toBe(false);
    expect(isDecisiveInterruption("trời", "vi")).toBe(false);
    expect(isDecisiveInterruption("dạ đúng rồi ạ", "vi")).toBe(false);
  });

  it("returns true immediately for explicit English stop and question tokens and question marks", () => {
    const samples = [
      "stop",
      "wait",
      "hold",
      "hold on",
      "no",
      "what",
      "what's that",
      "why",
      "who",
      "when",
      "where",
      "how",
      "okay, wait",
      "really?",
      "yeah?",
    ];
    for (const sample of samples) {
      expect(isDecisiveInterruption(sample, "en"), `EN stop/question: ${sample}`).toBe(true);
    }
  });

  it("returns true immediately for explicit Vietnamese stop and question tokens and question marks", () => {
    const samples = [
      "dừng",
      "dừng lại",
      "khoan",
      "đợi",
      "không",
      "sao",
      "gì",
      "ai",
      "đâu",
      "dạ không",
      "ừ, khoan",
      "vậy à?",
      "thế à?",
      "dừng".normalize("NFD"),
      "không".normalize("NFD"),
    ];
    for (const sample of samples) {
      expect(isDecisiveInterruption(sample, "vi"), `VI stop/question: ${sample}`).toBe(true);
    }
  });

  it("returns true for multi-word real questions with at least two non-backchannel content words", () => {
    const enSamples = [
      "tell me",
      "tell me about Melbourne",
      "yeah tell me",
      "I see, explain that",
      "yeah I wanted to ask",
      "can you repeat",
    ];
    for (const sample of enSamples) {
      expect(isDecisiveInterruption(sample, "en"), `EN multi-word: ${sample}`).toBe(true);
    }

    const viSamples = [
      "kể về Hà Nội",
      "kể tiếp đi",
      "dạ kể về Melbourne",
      "đúng rồi, nói thêm",
      "ừ nhưng mà",
    ];
    for (const sample of viSamples) {
      expect(isDecisiveInterruption(sample, "vi"), `VI multi-word: ${sample}`).toBe(true);
    }
  });
});

describe("isPauseCommand & isResumeCommand for local pause/resume without calling ask()", () => {
  it("recognises pure EN and VI pause/stop commands", () => {
    for (const sample of [
      "wait",
      "Wait a second",
      "hold on",
      "Hold on please",
      "one second",
      "stop",
      "pause",
      "hey wait",
      "okay hold on",
    ]) {
      expect(isPauseCommand(sample, "en"), `EN pause: ${sample}`).toBe(true);
    }
    for (const sample of [
      "khoan đã",
      "đợi chút",
      "đợi một chút nhé",
      "chờ chút",
      "dừng lại",
      "dạ khoan đã",
      "tạm dừng",
    ]) {
      expect(isPauseCommand(sample, "vi"), `VI pause: ${sample}`).toBe(true);
    }
  });

  it("never classifies questions or multi-clause interruptions as pure pause commands", () => {
    for (const sample of [
      "wait?",
      "hold on, what year was that?",
      "stop and tell me about Melbourne",
      "khoan đã, bà sinh năm nào?",
      "đợi chút kể về Hà Nội đi",
      "yeah",
      "mm-hm",
      "",
    ]) {
      expect(isPauseCommand(sample, "en"), `not pause: ${sample}`).toBe(false);
    }
  });

  it("recognises pure EN and VI resume commands and rejects questions", () => {
    for (const sample of ["okay go ahead", "ok go ahead", "go ahead", "continue", "keep going", "alright continue"]) {
      expect(isResumeCommand(sample, "en"), `EN resume: ${sample}`).toBe(true);
    }
    for (const sample of ["tiếp đi", "nói tiếp đi", "kể tiếp đi", "được rồi tiếp đi", "dạ tiếp đi", "tiếp tục"]) {
      expect(isResumeCommand(sample, "vi"), `VI resume: ${sample}`).toBe(true);
    }
    for (const sample of ["go ahead?", "continue telling me about 1968", "tiếp đi bà ơi năm nào?", "wait", ""]) {
      expect(isResumeCommand(sample, "en"), `not resume: ${sample}`).toBe(false);
    }
  });
});

describe("isRepeatRequest: repair requests replay the last answer instead of asking a new question", () => {
  it("matches short English repair requests, with or without a politeness word", () => {
    for (const text of ["What?", "sorry, what?", "Pardon", "say that again", "Could you repeat that?", "repeat please", "huh?"]) {
      expect(isRepeatRequest(text, "en"), text).toBe(true);
    }
  });

  it("matches Vietnamese repair requests", () => {
    for (const text of ["Nói lại đi", "dạ sao?", "gì cơ?", "nói lại đi ạ", "lặp lại", "cái gì cơ"]) {
      expect(isRepeatRequest(text, "vi"), text).toBe(true);
    }
  });

  it("does not match a real question that contains a repair word", () => {
    for (const text of [
      "what did she cook for dinner?",
      "what was the name of your first dog?",
      "tell me about the summer you repeated the story",
      "sao mẹ lại nấu món đó?",
      "",
      "mm",
    ]) {
      expect(isRepeatRequest(text, "en"), text).toBe(false);
    }
  });

  it("does not match a backchannel or a pause command", () => {
    expect(isRepeatRequest("yeah", "en")).toBe(false);
    expect(isRepeatRequest("wait", "en")).toBe(false);
  });
});

describe("repairRoute (where a repeat request goes)", () => {
  const base = { text: "sorry, what?", locale: "en" as const, held: false, localPause: false, speaking: false, handoff: false, hasAnswer: true };

  it("routes a repeat during a held barge-in or a local pause to replay, before any planner call", () => {
    expect(repairRoute({ ...base, held: true })).toBe("replay_held");
    expect(repairRoute({ ...base, localPause: true })).toBe("replay_local_pause");
    expect(repairRoute({ ...base, text: "nói lại đi", locale: "vi", held: true })).toBe("replay_held");
  });

  it("stops the current answer and replays it when speaking, and replays when idle", () => {
    expect(repairRoute({ ...base, speaking: true })).toBe("replay_speaking");
    expect(repairRoute(base)).toBe("replay_idle");
  });

  it("drops a repeat during a thinking-cue handoff rather than doubling the answer", () => {
    expect(repairRoute({ ...base, handoff: true })).toBe("swallow_handoff");
  });

  it("sends the request to the planner when there is no answer to repeat", () => {
    expect(repairRoute({ ...base, hasAnswer: false })).toBe("not_repair");
    expect(repairRoute({ ...base, held: true, hasAnswer: false })).toBe("not_repair");
  });

  it("leaves ordinary questions and pause or resume commands alone", () => {
    expect(repairRoute({ ...base, text: "when did grandfather move to Sydney?", held: true })).toBe("not_repair");
    expect(repairRoute({ ...base, text: "hold on", held: true })).toBe("not_repair");
  });
});

describe("holdAction (soft hold policy: duck and keep speaking)", () => {
  it("starts a soft hold on a possible interruption while the answer plays, and a hard hold when it does not", () => {
    expect(holdAction({ hold: "none", playing: true, event: "possible_interruption" })).toBe("start_soft_hold");
    expect(holdAction({ hold: "none", playing: false, event: "possible_interruption" })).toBe("start_hard_hold");
  });

  it("ignores a second possible interruption while any hold is active", () => {
    expect(holdAction({ hold: "soft", playing: true, event: "possible_interruption" })).toBe("ignore");
    expect(holdAction({ hold: "hard", playing: false, event: "possible_interruption" })).toBe("ignore");
  });

  it("keeps a soft hold playing on a backchannel by resuming unducked, and resumes a paused hold", () => {
    expect(holdAction({ hold: "soft", playing: true, event: "backchannel" })).toBe("resume_unducked");
    expect(holdAction({ hold: "hard", playing: false, event: "backchannel" })).toBe("resume_paused");
    expect(holdAction({ hold: "none", playing: true, event: "backchannel" })).toBe("ignore");
  });

  it("hardens a soft hold into a pause on a pause command, and does nothing else with a pause command", () => {
    expect(holdAction({ hold: "soft", playing: true, event: "pause_command" })).toBe("harden_then_pause");
    expect(holdAction({ hold: "hard", playing: false, event: "pause_command" })).toBe("ignore");
  });

  it("resumes a soft hold whose turn was a blip, since a blip carries no transcript", () => {
    expect(holdAction({ hold: "soft", playing: true, event: "turn_dropped" })).toBe("resume_unducked");
    expect(holdAction({ hold: "none", playing: true, event: "turn_dropped" })).toBe("ignore");
  });

  it("stops the voice on a decisive partial, a real transcript or a hold timeout, and only when a hold exists", () => {
    for (const event of ["decisive_partial", "real_transcript", "hold_timeout"] as const) {
      expect(holdAction({ hold: "soft", playing: true, event })).toBe("confirm_stop");
      expect(holdAction({ hold: "hard", playing: false, event })).toBe("confirm_stop");
      expect(holdAction({ hold: "none", playing: true, event })).toBe("ignore");
    }
  });
});

describe("acknowledgement phrases over the memorial's voice (2026-12-09)", () => {
  it("does not confirm an interruption on a live partial that is only the start of an acknowledgement", () => {
    for (const partial of ["I", "I hear", "I hear you", "I'm", "I’m with", "oh", "oh no", "con", "con hiểu", "cháu hiểu"]) {
      expect(isDecisiveInterruption(partial, "en"), `partial: ${partial}`).toBe(false);
    }
  });

  it("confirms once the partial grows past the acknowledgement", () => {
    for (const partial of ["I heard that she", "oh no, stop", "I hear you but", "how old was he", "con hiểu nhưng sao"]) {
      expect(isDecisiveInterruption(partial, "en"), `partial: ${partial}`).toBe(true);
    }
  });

  it("confirms at once on correction words (Vapi interruptionPhrases)", () => {
    for (const partial of ["actually", "nope", "nah", "but", "nhưng"]) {
      expect(isDecisiveInterruption(partial, "en"), `partial: ${partial}`).toBe(true);
    }
  });

  it("treats 'enough', 'be quiet' and Vietnamese 'thôi', 'đủ rồi' as pause commands, not questions", () => {
    for (const sample of ["enough", "That's enough.", "that’s enough", "be quiet", "shh", "okay, stop it", "silence please"]) {
      expect(isPauseCommand(sample, "en"), `EN pause: ${sample}`).toBe(true);
    }
    for (const sample of ["thôi", "Thôi đi.", "đủ rồi", "thôi đủ rồi", "dạ, đủ rồi ạ"]) {
      expect(isPauseCommand(sample, "vi"), `VI pause: ${sample}`).toBe(true);
    }
    expect(isPauseCommand("enough about the farm, tell me about school", "en")).toBe(false);
  });
});

describe("misunderstanding complaints (no new question in them)", () => {
  const complaints = [
    "No, that's not what I asked.",
    "That’s not what I meant.",
    "You misunderstood me",
    "Sorry, you misheard me.",
    "Wrong question.",
    "I didn't ask that",
    "Actually, that's not what I was asking",
    "Không phải vậy",
    "Dạ, không phải ý con",
    "Ý con không phải vậy.",
    "Bạn hiểu sai rồi",
    "Con không hỏi vậy",
  ];
  const questions = [
    "No, I meant your father.",
    "Sorry, I was asking about your father.",
    "That's not what I asked about the war in 1975, though",
    "What did you mean by that?",
    "Không phải, ý tôi là cha bạn làm nghề gì",
    "Tell me about the market",
    "no",
    "that's right",
    "",
  ];
  it.each(complaints)("treats %j as a complaint", (text) => {
    expect(isMisunderstandingComplaint(text)).toBe(true);
  });
  it.each(questions)("sends %j on as a question", (text) => {
    expect(isMisunderstandingComplaint(text)).toBe(false);
  });
  it("is not a repeat request, so the two paths never both fire", () => {
    for (const text of complaints) expect(isRepeatRequest(text)).toBe(false);
  });
});

describe("idle acknowledgements (nothing is playing)", () => {
  const acknowledgements = [
    "That's lovely.",
    "Wow, that's beautiful.",
    "What a lovely story",
    "Okay.",
    "I see.",
    "Mm-hm",
    "Right",
    "Hay quá",
    "Dạ con hiểu rồi.",
    "Vâng ạ",
  ];
  const thanks = ["Thank you.", "Thanks!", "Thank you so much", "Oh, thank you for sharing that.", "Cảm ơn bà.", "Dạ con cảm ơn bà nhiều ạ", "Cháu cảm ơn ông"];
  const requests = [
    "Thanks, tell me more.",
    "Thank you. What happened next?",
    "Thank you, and then?",
    "That's lovely, who was he?",
    "Okay, tell me about your father",
    "Tell me about the market",
    "Cảm ơn bà. Kể thêm đi",
    "Cảm ơn, rồi sao?",
    "How did you meet?",
    "No, that's not what I asked",
    "",
  ];
  const lang = (text: string) => (/[ạảãàáâăêôơưđ]/i.test(text) ? "vi" : "en");
  it.each(acknowledgements)("keeps %j in the room", (text) => {
    expect(isIdleAcknowledgement(text, lang(text))).toBe(true);
  });
  it.each(thanks)("sends %j to the server's warm route, not the room", (text) => {
    expect(isThanks(text)).toBe(true);
    expect(isIdleAcknowledgement(text, lang(text))).toBe(false);
  });
  it.each(requests)("still sends %j on as a question", (text) => {
    expect(isIdleAcknowledgement(text, lang(text))).toBe(false);
    expect(isThanks(text)).toBe(false);
  });
  it("keeps thanks out of the backchannel list, so a mid-answer 'thanks' does not keep the voice playing", () => {
    expect(isBackchannelOrNonSpeech("thank you")).toBe(false);
  });
});

describe("presence checks (C-G18)", () => {
  it.each(["Can you hear me?", "Hello? Are you still there?", "Hello? Hello?", "Is anyone there?", "Bà có nghe con nói không?", "A lô, a lô", "Con ở đó không?"])(
    "recognises %j",
    (text) => {
      expect(isPresenceCheck(text)).toBe(true);
    },
  );
  it.each(["Can you hear the birds in the recording?", "Were you there in 1979?", "Hello Grandma, where did you live?", "Okay", "", "Bà ở đâu?"])(
    "leaves %j alone",
    (text) => {
      expect(isPresenceCheck(text)).toBe(false);
    },
  );
});

describe("audit 2026-12-09 batch D detectors", () => {
  it.each(["hello?", "Hello", "you there?", "Are you there grandma?", "Bà ơi?", "Bà ơi bà có nghe con nói không?", "Bà có đó không?"])(
    "treats %j as a presence check while an answer is in flight (D3)",
    (text) => {
      expect(isPresenceCheck(text)).toBe(true);
    },
  );
  it.each(["thanks, stop", "enough, thanks", "cảm ơn, thôi", "thank you, stop"])("treats %j as a stop (D7)", (text) => {
    expect(isPauseCommand(text)).toBe(true);
  });
  it.each(["No thanks", "no, thank you", "No thank you grandma", "Dạ không ạ", "Không cần đâu ạ"])("keeps %j as a polite no (D7)", (text) => {
    expect(isPoliteDecline(text)).toBe(true);
    expect(isIdleAcknowledgement(text)).toBe(true);
  });
  it.each(["Thank you grandma", "thanks mum for sharing"])("hears %j as thanks (D7)", (text) => {
    expect(isThanks(text)).toBe(true);
  });
  it("does not replay on a bare apology, but does on 'sorry?' (D8)", () => {
    expect(isRepeatRequest("sorry")).toBe(false);
    expect(isRepeatRequest("Sorry?")).toBe(true);
    expect(isRepeatRequest("sorry, what?")).toBe(true);
  });
  it.each(["No, I meant your father", "No, what was his name?", "Stop asking me that, where did you live?"])("still sends %j", (text) => {
    expect(isPoliteDecline(text)).toBe(false);
    expect(isPauseCommand(text)).toBe(false);
  });
});

describe("Vietnamese without diacritics reads like the marked form (ASR and typed input)", () => {
  it.each(["Cam on ba", "Cam on ba nhieu a", "Da cam on"])("hears %j as thanks", (text) => {
    expect(isThanks(text)).toBe(true);
  });
  it.each(["Khoan da", "Doi chut", "Dung lai"])("hears %j as a pause", (text) => {
    expect(isPauseCommand(text)).toBe(true);
  });
  it("hears 'Tiep di' as resume and 'Noi lai di' as a repeat request", () => {
    expect(isResumeCommand("Tiep di")).toBe(true);
    expect(isRepeatRequest("Noi lai di")).toBe(true);
  });
  it.each(["Da con hieu roi", "Hay qua", "Vang a"])("keeps %j as an acknowledgement", (text) => {
    expect(isIdleAcknowledgement(text)).toBe(true);
  });
  it.each(["Da khong a", "Khong can dau a"])("keeps %j as a polite no", (text) => {
    expect(isPoliteDecline(text)).toBe(true);
  });
  it("still sends a real Vietnamese question without marks", () => {
    for (const text of ["Hoi nho ba o dau", "Ba lam nghe gi", "Cho cua ba ban gi"]) {
      expect(isPauseCommand(text) || isThanks(text) || isIdleAcknowledgement(text) || isRepeatRequest(text)).toBe(false);
    }
  });
});

describe("what a pause command acts on (audit D4)", () => {
  const base = { held: false, localPause: false, playing: false, preparing: false };
  it.each([
    [{ ...base, held: true, preparing: true }, "held"],
    [{ ...base, localPause: true, preparing: true }, "already_paused"],
    [{ ...base, playing: true, preparing: true }, "playback"],
    [{ ...base, preparing: true }, "answer"],
    [base, "none"],
  ] as const)("%j -> %s", (state, expected) => {
    expect(pauseCommandTarget(state)).toBe(expected);
  });
});

describe("inBargeInBackoff (Vapi backoffSeconds pattern)", () => {
  const now = 10_000;
  it("is false when no barge-in has happened", () => {
    expect(inBargeInBackoff(null, now)).toBe(false);
    expect(inBargeInBackoff(undefined as unknown as number, now)).toBe(false);
  });
  it("is true within BACKOFF_AFTER_BARGE_MS of a confirmed barge-in", () => {
    expect(inBargeInBackoff(now - 500, now)).toBe(true);
    expect(inBargeInBackoff(now - 1000, now)).toBe(true);
  });
  it("is false after BACKOFF_AFTER_BARGE_MS", () => {
    expect(inBargeInBackoff(now - 1001, now)).toBe(false);
    expect(inBargeInBackoff(now - 2000, now)).toBe(false);
  });
  it("is false for a future barge-in time", () => {
    expect(inBargeInBackoff(now + 500, now)).toBe(false);
  });
});
