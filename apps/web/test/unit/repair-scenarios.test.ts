import { describe, expect, it } from "vitest";
import {
  isMisunderstandingComplaint,
  isPauseCommand,
  isPoliteDecline,
  isPresenceCheck,
  isRepeatRequest,
  isResumeCommand,
  isThanks,
} from "@/lib/talk/false-barge-in";

/** Scripted repair scenarios (gap C-G7): each short thing a listener says maps to exactly one repair category. */
const detectors = {
  repeat: isRepeatRequest,
  pause: isPauseCommand,
  resume: isResumeCommand,
  complaint: isMisunderstandingComplaint,
  presence: isPresenceCheck,
  thanks: isThanks,
  decline: isPoliteDecline,
} as const;
type Category = keyof typeof detectors | "question";

const scenarios: Array<[string, Category]> = [
  ["sorry, what?", "repeat"], ["what did you say?", "repeat"], ["say that again please", "repeat"], ["can you repeat that?", "repeat"],
  ["pardon?", "repeat"], ["bà nói lại đi", "repeat"], ["Dạ? Bà nói gì ạ?", "repeat"], ["ba noi lai duoc khong", "repeat"], ["noi lai a", "repeat"],
  ["Sorry, could you say that again?", "repeat"], ["Can you go over that once more?", "repeat"], ["Bà nói lại giùm con", "repeat"], ["Nói lại coi bà", "repeat"],
  ["Wait, wait", "pause"], ["Pause for a moment", "pause"], ["Đợi con chút bà ơi", "pause"], ["Tạm dừng chút", "pause"],
  ["Sorry, keep going", "resume"], ["Rồi, bà tiếp đi", "resume"],
  ["You've misunderstood me", "complaint"], ["That's the wrong story", "complaint"], ["Bà hiểu nhầm ý con rồi", "complaint"], ["That wasn't my question", "complaint"],
  ["Can you go over what you said about the boat?", "question"], ["Pause, what happened to the boat?", "question"], ["Rồi bà kể về chuyến tàu đi", "question"],
  ["wait", "pause"], ["hold on a second", "pause"], ["stop for a moment", "pause"], ["khoan đã bà", "pause"], ["khoan da ba", "pause"], ["thoi a", "pause"], ["khoan a", "pause"], ["dừng lại một chút", "pause"],
  ["go on", "resume"], ["continue please", "resume"], ["okay, carry on", "resume"], ["tiếp đi bà", "resume"], ["tiep di ba", "resume"],
  ["that's not what I asked", "complaint"], ["you didn't answer my question", "complaint"], ["no, I meant the other one", "question"], ["bà trả lời sai rồi", "complaint"], ["con không hỏi cái đó", "complaint"],
  ["are you there?", "presence"], ["hello? can you hear me?", "presence"], ["bà còn đó không", "presence"], ["ba oi, ba nghe con khong", "presence"],
  ["thank you", "thanks"], ["thanks so much, grandma", "thanks"], ["cảm ơn bà", "thanks"], ["cam on ba", "thanks"],
  ["no thanks", "decline"], ["not right now", "decline"], ["thôi ạ", "pause"],
  ["What was the village like?", "question"], ["Bà kể về mùa lũ đi", "question"], ["Tell me about your wedding", "question"], ["Why did you leave?", "question"],
  ["What did you say to him that day?", "question"], ["Bà nói gì với ông hôm đó?", "question"], ["Did you wait long for the boat?", "question"], ["Khoan, bà có nhớ năm đó không?", "question"],
];

describe("scripted repair scenarios (C-G7)", () => {
  it.each(scenarios)("%j reads as %s and nothing else", (text, want) => {
    const locale = /[à-ỹ]|\b(ba|bà|con|khoan|tiep|tiếp|thoi|thôi|cam|cảm|noi|nói)\b/i.test(text) ? "vi" : "en";
    const hits = (Object.keys(detectors) as Array<keyof typeof detectors>).filter((name) => (detectors[name] as (t: string, l?: "en" | "vi") => boolean)(text, locale));
    expect(hits).toEqual(want === "question" ? [] : [want]);
  });
});
