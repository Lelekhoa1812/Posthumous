import { describe, expect, it } from "vitest";
import { groundFacts, preferTimeMatchedUnits, resolveUnnamedSpeakerQuotes } from "../../src/ground";
import { PLANNER_PROMPT } from "../../src/prompts";
import type { VerifiedProposition } from "../../src/types";
import { ASSET, SEG, SEG_2, pack, unit } from "./pack";

describe("archive playback matches any requested day (M3-4)", () => {
  const letter = () =>
    pack([
      unit({
        unitId: "letter",
        text: "Dear family, the farm was sold in the spring.",
        assertionKind: "DOCUMENTED",
        authoredBySubject: false,
        timeFrom: "1979-03-03",
      }),
    ]);

  it("plays the unit whose date matches an English day named in the question, for any year", () => {
    const grounded = groundFacts({ question: "Show the original 3 March 1979 letter.", pack: letter(), propositions: [] });
    expect(grounded.textClip).toBe(true);
    expect(grounded.clipUnitId).toBe("letter");
  });

  it("plays the unit whose date matches an ISO day named in the question", () => {
    const grounded = groundFacts({ question: "Play the original letter from 1979-03-03.", pack: letter(), propositions: [] });
    expect(grounded.textClip).toBe(true);
    expect(grounded.clipUnitId).toBe("letter");
  });

  it("plays the unit for a Vietnamese day (ngày d tháng m năm y)", () => {
    const grounded = groundFacts({ question: "Cho xem ghi chú gốc ngày 3 tháng 3 năm 1979.", pack: letter(), propositions: [] });
    expect(grounded.textClip).toBe(true);
    expect(grounded.clipUnitId).toBe("letter");
  });

  it("does not offer the recording of a unit whose audio is withheld", () => {
    const withheld = pack([unit({ unitId: "letter", text: "Dear family.", timeFrom: "1979-03-03", audioWithheld: true })]);
    const grounded = groundFacts({ question: "Play the original letter from 1979-03-03.", pack: withheld, propositions: [] });
    expect(grounded.textClip).toBe(false);
    expect(grounded.clipUnitId).toBeNull();
  });

  it("does not clip when the named day matches no unit", () => {
    const grounded = groundFacts({ question: "Show the original 4 March 1979 letter.", pack: letter(), propositions: [] });
    expect(grounded.textClip).toBe(false);
    expect(grounded.clipUnitId).toBeNull();
  });
});

describe("planner prompt carries no corpus-specific rules (M3-4)", () => {
  it("names no fixture subject, place, date or object from the eval corpus", () => {
    const text = PLANNER_PROMPT.text.toLowerCase();
    for (const term of ["pagoda", "television", "fictional", "minh", "roof", "helen", "hòa", "1998", "2016", "sydney"]) {
      expect(text, term).not.toContain(term);
    }
  });
});

describe("Wave 11A: speaker-name resolution, contemporaneous date binding and mixed forwarded attribution", () => {
  function verified(unitId: string, segmentId: string, quote: string, kind: "DIRECT" | "CORROBORATED" = "CORROBORATED"): VerifiedProposition {
    return {
      id: "p1",
      text: quote,
      kind,
      claimIds: [],
      directQuote: true,
      evidence: [{ unitId, segmentId, assetId: ASSET, version: 1, charStart: 0, charEnd: quote.length, quote }],
    };
  }

  it("keeps a first-person chat quote when that line's speaker prefix names the asked person", () => {
    const chat = [
      "[15/03/2022, 10:14:02] Ada Nguyen: David Tran, please bring the blue teapot to Sunday lunch.",
      "[15/03/2022, 10:14:40] David Tran: I will bring the blue teapot, Mum.",
    ].join("\n");
    const pk = pack([unit({ unitId: "chat", text: chat, authoredBySubject: false, assertionKind: "THIRD_PARTY" })]);
    const bare = verified("chat", SEG, "I will bring the blue teapot, Mum.", "CORROBORATED");
    expect(resolveUnnamedSpeakerQuotes("Which David will bring the blue teapot?", pk, [bare])[0]?.text).toBe(
      "I will bring the blue teapot, Mum.",
    );
    expect(resolveUnnamedSpeakerQuotes("David nào sẽ mang ấm trà màu xanh?", pk, [bare])[0]?.text).toBe(
      "I will bring the blue teapot, Mum.",
    );
  });

  it("replaces an unnamed first-person chat quote with the named sentence in the same unit for who/which questions (EN & VI)", () => {
    const chat = [
      "David Tran, please bring the blue teapot to Sunday lunch.",
      "I will bring the blue teapot, Mum.",
    ].join("\n");
    const pk = pack([unit({ unitId: "chat", text: chat, authoredBySubject: false, assertionKind: "THIRD_PARTY" })]);
    const bare = verified("chat", SEG, "I will bring the blue teapot, Mum.", "CORROBORATED");

    const en = resolveUnnamedSpeakerQuotes("Which David will bring the blue teapot?", pk, [bare]);
    expect(en[0]?.text).toBe("David Tran, please bring the blue teapot to Sunday lunch.");

    const vi = resolveUnnamedSpeakerQuotes("David nào sẽ mang ấm trà màu xanh?", pk, [bare]);
    expect(vi[0]?.text).toBe("David Tran, please bring the blue teapot to Sunday lunch.");

    // A chat-export quote whose speaker prefix names the asked person stays as that person's sentence.
    const prefixedChat = [
      "[15/03/2022, 10:14:02] Ada Nguyen: David Tran, please bring the blue teapot to Sunday lunch.",
      "[15/03/2022, 10:14:40] David Tran: I will bring the blue teapot, Mum.",
    ].join("\n");
    const prefixedPk = pack([unit({ unitId: "prefixed", text: prefixedChat, authoredBySubject: false, assertionKind: "THIRD_PARTY" })]);
    const prefixed = verified("prefixed", SEG, "[15/03/2022, 10:14:40] David Tran: I will bring the blue teapot, Mum.", "CORROBORATED");
    expect(resolveUnnamedSpeakerQuotes("David nào sẽ mang ấm trà màu xanh?", prefixedPk, [prefixed])[0]?.text).toBe(
      prefixed.text,
    );
    expect(resolveUnnamedSpeakerQuotes("Which David will bring the blue teapot?", prefixedPk, [prefixed])[0]?.text).toBe(
      prefixed.text,
    );

    // If no separate named prose sentence exists in the unit, the chat-prefixed line stays untouched.
    const singleChat = pack([
      unit({
        unitId: "solo-chat",
        text: "[15/03/2022, 10:14:40] David Tran: I will bring the blue teapot, Mum.",
        authoredBySubject: false,
        assertionKind: "THIRD_PARTY",
      }),
    ]);
    const soloPrefixed = verified("solo-chat", SEG, "[15/03/2022, 10:14:40] David Tran: I will bring the blue teapot, Mum.", "CORROBORATED");
    expect(resolveUnnamedSpeakerQuotes("David nào sẽ mang ấm trà màu xanh?", singleChat, [soloPrefixed])[0]?.text).toBe(
      soloPrefixed.text,
    );

    // Already-named quotes and subject-authored units stay untouched.
    const named = verified("chat", SEG, "David Tran, please bring the blue teapot to Sunday lunch.", "CORROBORATED");
    expect(resolveUnnamedSpeakerQuotes("Which David will bring the blue teapot?", pk, [named])[0]?.text).toBe(named.text);
    const subjectPk = pack([unit({ unitId: "own", text: "I will bring the blue teapot, Mum.", authoredBySubject: true, assertionKind: "SUBJECT_DIRECT" })]);
    const ownProp = verified("own", SEG, "I will bring the blue teapot, Mum.", "DIRECT");
    expect(resolveUnnamedSpeakerQuotes("Who will bring the blue teapot?", subjectPk, [ownProp])[0]?.text).toBe(ownProp.text);
  });

  it("prefers a contemporaneous dated unit when two subject units share the exact same verbatim quote", () => {
    const sentence = "I planted a citrus tree in the back yard on 3 March 2021.";
    const pk = pack([
      unit({
        unitId: "later-transcript",
        segmentId: SEG,
        text: `My name is Ada. ${sentence}`,
        timeFrom: "2023-11-02",
        timeTo: "2023-11-02",
        authoredBySubject: true,
        assertionKind: "SUBJECT_DIRECT",
      }),
      unit({
        unitId: "primary-letter",
        segmentId: SEG_2,
        text: `Footscray, 3 March 2021.\n${sentence}`,
        timeFrom: "2021-03-03",
        timeTo: "2021-03-03",
        authoredBySubject: true,
        assertionKind: "SUBJECT_DIRECT",
      }),
    ]);
    const citedLater = verified("later-transcript", SEG, sentence, "DIRECT");
    const vi = preferTimeMatchedUnits("Ngày 3 tháng 3 năm 2021 Ada trồng gì?", pk, [citedLater]);
    expect(vi[0]?.evidence[0]?.unitId).toBe("primary-letter");
    expect(vi[0]?.evidence[0]?.segmentId).toBe(SEG_2);
    expect(vi[0]?.text).toBe(sentence);

    const en = preferTimeMatchedUnits("What did Ada plant on 3 March 2021?", pk, [citedLater]);
    expect(en[0]?.evidence[0]?.unitId).toBe("primary-letter");
  });

  it("does not answer an attribution question from a forwarded email without a plan", () => {
    const email = "I am forwarding Clara's note. Her words are hers, not mine.\n--- Forwarded ---\nClara: I will bring the biscuits.";
    const chat = "Clara: I can bring biscuits. These words are Helen Carter's, not Mai Linh Tran's.";
    const pk = pack([
      unit({ unitId: "chat", segmentId: SEG, text: chat, authoredBySubject: false, assertionKind: "THIRD_PARTY" }),
      unit({ unitId: "fwd", segmentId: SEG_2, text: email, authoredBySubject: false, assertionKind: "THIRD_PARTY" }),
    ]);
    const en = groundFacts({ question: "Did Ada herself say she will bring the biscuits?", pack: pk, propositions: [] });
    // C-G44: grounding no longer answers attribution questions on the planner's behalf.
    expect(en.propositions).toEqual([]);
  });
});
