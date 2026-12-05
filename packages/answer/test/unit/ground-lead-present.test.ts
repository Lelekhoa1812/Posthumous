import { describe, expect, it } from "vitest";
import { groundFacts, presentOnly, pruneContextlessDisclaimers, pruneDanglingLeads } from "../../src/ground";
import type { VerifiedProposition } from "../../src/types";
import { pack, unit } from "./pack";

const prop = (id: string, quote: string) => ({ id, text: quote, evidence: [{ unitId: "u", segmentId: "s", assetId: "a", version: 1, charStart: 0, charEnd: quote.length, quote }] }) as unknown as VerifiedProposition;

describe("pruneDanglingLeads", () => {
  it("drops a bare-pronoun line when another line names its subject", () => {
    const kept = pruneDanglingLeads([prop("p1", "He had a very rough time."), prop("p2", "Buzz had a very difficult childhood.")]);
    expect(kept.map((p) => p.id)).toEqual(["p2"]);
  });
  it("keeps a lone dangling line and keeps all when every line dangles", () => {
    expect(pruneDanglingLeads([prop("p1", "He was kind.")])).toHaveLength(1);
    expect(pruneDanglingLeads([prop("p1", "He was kind."), prop("p2", "She was proud.")])).toHaveLength(2);
  });
});

describe("presentOnly", () => {
  const general = prop("p1", "Well, I think that NASA remains a very important entity in the country's future.");
  const current = prop("p2", "I'm not competent to really analyze current NASA.");
  it("keeps only lines that speak about the present when the question is about now", () => {
    expect(presentOnly("What do you think of today's NASA, right now?", [general, current]).map((p) => p.id)).toEqual(["p2"]);
    expect(presentOnly("What do you think of today's NASA?", [general])).toHaveLength(0);
  });
  it("leaves other questions alone", () => {
    expect(presentOnly("What did you think of NASA in the sixties?", [general])).toHaveLength(1);
  });
});

describe("pruneContextlessDisclaimers", () => {
  it("drops borrowed generic English disclaimers that share no topic tokens with the question", () => {
    expect(
      pruneContextlessDisclaimers(
        "What did the children say when you told them you were leaving for the Moon?",
        [prop("p1", "I don’t have any idea what it was. I can’t remember. It wasn’t very important.")],
      ),
    ).toHaveLength(0);
    expect(
      pruneContextlessDisclaimers("What street did you grow up on?", [prop("p1", "I don’t remember that.")]),
    ).toHaveLength(0);
    expect(
      pruneContextlessDisclaimers("How many hours did you sleep on 12 April 1999?", [prop("p1", "I don’t know.")]),
    ).toHaveLength(0);
    expect(
      pruneContextlessDisclaimers("What brand was the brandy?", [
        prop("p1", "Well, you know, I really don't recall."),
        prop("p2", "Not sure, really."),
        prop("p3", "No idea."),
      ]),
    ).toHaveLength(0);
  });

  it("drops bare Vietnamese epistemic disclaimers when they share no topic tokens with the question", () => {
    expect(
      pruneContextlessDisclaimers("Con mèo đầu tiên tên là gì?", [
        prop("p1", "Tôi không biết."),
        prop("p2", "Không nhớ nữa."),
        prop("p3", "Chẳng nhớ."),
      ]),
    ).toHaveLength(0);
  });

  it("keeps disclaimers that name a topic token from the question or include substantive detail", () => {
    const nasa = prop("p1", "I don't know much about NASA.");
    expect(pruneContextlessDisclaimers("What do you think of NASA?", [nasa])).toEqual([nasa]);

    const viDay = prop("p2", "Tôi không nhớ ngày tôi xuống sân bay.");
    expect(pruneContextlessDisclaimers("Mai Linh có nhớ ngày xuống sân bay không?", [viDay])).toEqual([viDay]);

    const detailed = prop("p3", "Don’t know why. Nobody ever said anything to me about it.");
    expect(pruneContextlessDisclaimers("Why did they choose you?", [detailed])).toEqual([detailed]);
  });

  it("runs inside groundFacts before pruneDanglingLeads so a lone substantive line survives", () => {
    const disclaimer = prop("p1", "I don't know.");
    const substantive = prop("p2", "He flew the F-104 for two years.");
    const evidence = pack([unit({ unitId: "u", text: "I don't know. He flew the F-104 for two years." })]);
    const grounded = groundFacts({
      question: "What aircraft did he fly?",
      pack: evidence,
      propositions: [disclaimer, substantive],
    });
    expect(grounded.propositions.map((item) => item.id)).toEqual(["p2"]);
  });
});
