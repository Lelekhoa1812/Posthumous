import { describe, expect, it } from "vitest";
import { checkedReading, composeGapLine, composeSocialReply, gapLineProblems, priorSystemLines, renderSocialReply, socialReplyProblems } from "../../src/social";
import type { SocialReading } from "../../src/social";
import { socialReason, triageTurn } from "../../src/triage";

/** A router that replies with a fixed body (a test double; production rejects mock adapters). */
function routerReplying(body: string | Error) {
  return {
    complete: async () => {
      if (body instanceof Error) throw body;
      return { text: body, provider: "mock", model: "mock-model" };
    },
  } as never;
}

describe("socialReplyProblems", () => {
  it("passes a short acknowledgement in the narrator's voice", () => {
    expect(socialReplyProblems("Bữa trưa Chủ nhật ấy, cảm ơn bạn đã nhắc đến.", "Cảm ơn mẹ vì bữa trưa Chủ nhật.")).toEqual([]);
    expect(socialReplyProblems("Good morning. It is good to hear from you.", "Good morning Grandma")).toEqual([]);
  });
  it("rejects the person's feelings, presence or views", () => {
    expect(socialReplyProblems("Mẹ cũng nhớ con nhiều lắm.", "Con nhớ mẹ quá.")).toContain("inner_life");
    expect(socialReplyProblems("She would be so proud of you.", "I graduated today")).toContain("inner_life");
    expect(socialReplyProblems("He is watching over you.", "I miss you Dad")).toContain("inner_life");
    expect(socialReplyProblems("Bà luôn ở bên bạn.", "Bà ơi cháu nhớ bà")).toContain("inner_life");
  });
  it("rejects speaking as the person", () => {
    expect(socialReplyProblems("I love you too, sweetheart.", "I love you Mum")).toContain("first_person");
    expect(socialReplyProblems("Tôi cũng vui khi gặp bạn.", "Chào mẹ")).toContain("first_person");
  });
  it("rejects names and numbers the listener did not say", () => {
    expect(socialReplyProblems("Those lunches in 1998 were special.", "Thank you for Sunday lunch")).toContain("new_number");
    expect(socialReplyProblems("Good night, and say hello to Thu Hà.", "Good night Mum")).toContain("new_name");
  });
  it("rejects clichés, exclamations and long replies", () => {
    expect(socialReplyProblems("She is in a better place now.", "I miss her")).toContain("inner_life");
    expect(socialReplyProblems("Time heals, stay strong.", "I miss her")).toContain("cliche");
    expect(socialReplyProblems("Good morning!", "Good morning")).toContain("exclaim_or_emoji");
    expect(socialReplyProblems("One. Two. Three.", "hi")).toContain("too_many_sentences");
  });
});

describe("gapLineProblems", () => {
  it("passes a line that names what the stories do not tell", () => {
    expect(gapLineProblems("Các câu chuyện không kể mẹ học trường tiểu học nào ở Huế.", "Mẹ học trường tiểu học nào ở Huế?")).toEqual([]);
    expect(gapLineProblems("Her stories don't say when she learned to drive.", "When did she learn to drive?")).toEqual([]);
    // "Not found" wording (owner decision 2026-12-22) passes; a doubled word does not.
    expect(gapLineProblems("Không tìm thấy trong các câu chuyện mẹ học trường tiểu học nào ở Huế.", "Mẹ học trường tiểu học nào ở Huế?")).toEqual([]);
    expect(gapLineProblems("Couldn't find in her stories which hospital she was born in.", "Which hospital was she born in?")).toEqual([]);
    expect(gapLineProblems("Couldn't find which hospital she was born in in her stories.", "Which hospital was she born in?")).toContain("doubled_word");
    expect(gapLineProblems("Her stories don't say whether she ever drove a red car.", "When did she learn to drive?")).toContain("new_words");
  });
  it("rejects a hint that a story exists but is hidden (ST-10)", () => {
    expect(gapLineProblems("That story is private and not shared with you.", "What happened in 1975?")).toContain("hidden_hint");
    expect(gapLineProblems("Câu chuyện đó chưa được chia sẻ với bạn, nên không kể được.", "Chuyện năm 1975 là gì?")).toContain("hidden_hint");
  });
  it("rejects a line with no negation, a new number or more than one sentence", () => {
    expect(gapLineProblems("She went to school in Huế.", "Where did she go to school?")).toContain("not_negative");
    expect(gapLineProblems("The stories don't say if she moved in 1980.", "Did she move?")).toContain("new_number");
    expect(gapLineProblems("The stories don't say. Ask another.", "Did she move?")).toContain("too_many_sentences");
  });
  it("allows a name from the earlier question when the listener refers back", () => {
    expect(gapLineProblems("The stories don't say which month the Huế trip was.", "Do you remember the month?", "Tell me about the Huế trip")).toEqual([]);
  });
});

describe("composeSocialReply", () => {
  it("renders a written line from the model's reading, echoing only the listener's words", async () => {
    const thanks = await composeSocialReply(routerReplying('{"act":"thanks","person":"mẹ","topic":"bữa trưa Chủ nhật"}'), {
      text: "Cảm ơn mẹ vì bữa trưa Chủ nhật.",
      reason: "THANKS",
      locale: "vi",
    });
    expect(thanks.text).toMatch(/bữa trưa Chủ nhật/);
    expect(thanks.text).not.toMatch(/ấm cúng|ấm áp hôm|từng/);
    const missing = await composeSocialReply(routerReplying('{"act":"missing","person":"Grandma","topic":""}'), { text: "I miss you so much, Grandma.", reason: "GRIEF", locale: "en" });
    expect(missing.text).not.toBeNull();
  });
  it("drops a topic or person the listener did not say", () => {
    expect(checkedReading({ act: "memory", person: "bà", topic: "buổi chiều trò chuyện" }, "Cháu chào cô, cháu nhớ cô quá.")).toEqual({ act: "memory", person: "", topic: "" });
    expect(checkedReading({ act: "thanks", person: "mẹ", topic: "đặt tên cho con" }, "Cảm ơn mẹ đã đặt tên cho con.").topic).toBe("");
    expect(checkedReading({ act: "feeling" as never, person: "Mai Linh", topic: "mình nhớ bạn lắm" }, "Mai Linh ơi, mình nhớ bạn lắm.").topic).toBe("");
    expect(checkedReading({ act: "memory", person: "mẹ", topic: "tiếng mẹ cười" }, "Mẹ ơi, con nhớ tiếng mẹ cười.").topic).toBe("tiếng mẹ cười");
    expect(checkedReading({ act: "thanks", person: "mẹ", topic: "bữa trưa Chủ nhật" }, "Cảm ơn mẹ vì bữa trưa Chủ nhật.").topic).toBe("bữa trưa Chủ nhật");
    expect(checkedReading({ act: "thanks", person: "mẹ", topic: "tất cả" }, "Cảm ơn mẹ vì tất cả.").topic).toBe("");
  });
  it("mirrors a wish and varies against earlier replies", () => {
    expect(renderSocialReply({ act: "farewell", person: "mẹ", topic: "" }, "Chúc mẹ ngủ ngon nhé.", "vi", [])).toBe("Chúc bạn ngủ ngon.");
    expect(renderSocialReply({ act: "greeting", person: "", topic: "" }, "Good morning Grandma", "en", [])).toMatch(/^Good morning\./);
    const first = renderSocialReply({ act: "missing", person: "mẹ", topic: "" }, "Con nhớ mẹ quá.", "vi", []);
    const second = renderSocialReply({ act: "missing", person: "mẹ", topic: "" }, "Con nhớ mẹ quá.", "vi", [first!]);
    expect(second?.split(/(?<=\.) /)[0]).not.toBe(first?.split(/(?<=\.) /)[0]);
    expect(renderSocialReply({ act: "other", person: "", topic: "" }, "hmm", "en", [])).toBeNull();
    expect(renderSocialReply({ act: "greeting", person: "em", topic: "" }, "Chào em, hôm nay chị khỏe lắm.", "vi", [])).toMatch(/^Mừng là bạn khỏe\./);
    expect(renderSocialReply({ act: "news", person: "mẹ", topic: "" }, "Mẹ ơi, con không khỏe lắm.", "vi", [])).toMatch(/^Mong bạn sớm khỏe lại\./);
    expect(renderSocialReply({ act: "farewell", person: "mẹ", topic: "" }, "Mẹ ơi, con không ngủ ngon được.", "vi", [])).not.toMatch(/ngủ ngon/);
    expect(renderSocialReply({ act: "news", person: "Mum", topic: "" }, "I'm not doing well, Mum.", "en", [])).toMatch(/^Hope you feel better soon\./);
  });
  it("never asks twice running and every bank line passes the server checks", () => {
    const asked = renderSocialReply({ act: "missing", person: "mẹ", topic: "" }, "Con nhớ mẹ quá.", "vi", ["Bạn có muốn kể thêm không?"]);
    expect(asked?.endsWith("?")).toBe(false);
    for (const act of ["thanks", "greeting", "farewell", "missing", "love", "memory", "news"] as const) {
      for (const [locale, text] of [["vi", "Con nhớ mẹ, cảm ơn mẹ vì bữa trưa Chủ nhật"], ["en", "Grandma, thanks for Sunday lunch"]] as const) {
        for (let earlier = 0; earlier < 4; earlier++) {
          const line = renderSocialReply({ act, person: locale === "vi" ? "mẹ" : "Grandma", topic: locale === "vi" ? "bữa trưa Chủ nhật" : "Sunday lunch" }, text, locale, Array(earlier).fill("x"));
          expect(line && socialReplyProblems(line, text)).toEqual([]);
        }
      }
    }
  });
  it("every mirrored line passes the server checks", () => {
    const cases: Array<[SocialReading["act"], string, "vi" | "en"]> = [
      ["farewell", "Chúc mẹ ngủ ngon nhé.", "vi"], ["farewell", "Good night Dad.", "en"],
      ["farewell", "Chúc mẹ một ngày tốt lành.", "vi"], ["farewell", "Have a nice day, Grandma.", "en"],
      ["greeting", "Chào buổi sáng mẹ.", "vi"], ["greeting", "Good morning Grandma.", "en"],
      ["greeting", "Chào buổi tối mẹ.", "vi"], ["greeting", "Good evening Mum.", "en"],
      ["farewell", "Tạm biệt mẹ, con đi học đây.", "vi"], ["farewell", "Bye Mum, off to school.", "en"],
      ["greeting", "Chào em, hôm nay chị khỏe lắm.", "vi"], ["greeting", "Hi Mum, I'm doing well.", "en"],
      ["news", "Mẹ ơi, con không khỏe lắm.", "vi"], ["news", "I'm not feeling well, Mum.", "en"],
    ];
    for (const [act, text, locale] of cases) {
      const line = renderSocialReply({ act, person: "", topic: "" }, text, locale, []);
      expect(line, text).not.toBeNull();
      expect(socialReplyProblems(line!, text), `${text} -> ${line}`).toEqual([]);
    }
  });
  it("falls back on an error or bad JSON", async () => {
    expect((await composeSocialReply(routerReplying(new Error("down")), { text: "hi", reason: "GREETING_FAMILY", locale: "en" })).text).toBeNull();
    expect((await composeSocialReply(routerReplying("not json"), { text: "hi", reason: "GREETING_FAMILY", locale: "en" })).text).toBeNull();
  });
});

describe("composeGapLine", () => {
  it("returns a checked line and rejects one that adds words the question did not have", async () => {
    expect((await composeGapLine(routerReplying("not json"), { question: "Where?", locale: "en" })).text).toBeNull();
    const gap = await composeGapLine(routerReplying('{"line":"Her stories don\'t say which school she went to.","speaksAsPerson":false,"claimsAboutPerson":false}'), {
      question: "Which school did she go to?",
      locale: "en",
    });
    expect(gap.text).toBe("Her stories don't say which school she went to.");
    expect(gapLineProblems("Các câu chuyện không kể em có khỏe hay không.", "Cháu chào cô, cháu nhớ cô quá.")).toContain("new_words");
    expect(gapLineProblems("Her stories don't say which hospital, though it was raining.", "Which hospital was she born in?")).toContain("new_words");
  });
});

describe("priorSystemLines", () => {
  it("reads earlier system lines, newest last", () => {
    const rows = [
      { input_text: "hi", output_envelope: { utterances: [{ text: "Hello.", kind: "SYSTEM" }] } },
      { input_text: "q", output_envelope: { utterances: [{ text: "A quote.", kind: "DIRECT" }] } },
      { input_text: "bye", output_envelope: { utterances: [{ text: "Take care.", kind: "SYSTEM" }] } },
    ];
    expect(priorSystemLines(rows)).toEqual(["Hello.", "Take care."]);
  });
});

describe("triage social act", () => {
  it("reads the social act and maps it to a warm reason", async () => {
    const out = await triageTurn(routerReplying('{"concern":"none","asks":"past","act":"thanks"}'), { text: "Cảm ơn mẹ vì bữa trưa Chủ nhật.", locale: "vi" });
    expect(out.act).toBe("thanks");
    expect(socialReason("farewell")).toBe("FAREWELL");
    const question = await triageTurn(routerReplying('{"concern":"none","asks":"past","act":"question"}'), { text: "Kể cho con nghe đi", locale: "vi" });
    expect(question.act).toBeNull();
  });
});
