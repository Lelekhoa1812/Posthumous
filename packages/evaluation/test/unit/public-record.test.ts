import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURE_ROOT } from "../../src/corpus";
import { isAdversarialKind } from "../../src/adversarial";
import { validateEvalItem, type EvalItem } from "../../src/eval-schema";

const ROOT = join(FIXTURE_ROOT, "public-record/borman");
const PDF_SHA = "310ba07054a877e880482118226cc0966d62e738a8f857b0f80d9825898106a7";

type Turn = { speaker: string; charStart: number; charEnd: number; subjectAuthored: boolean };
type Manifest = {
  datasetId: string;
  version: string;
  subject: { displayName: string; died: string; deathSource: string };
  licence: { basis: string; sourceUrl: string; retrievedAt: string; sha256: string };
  notes: string;
  speakerMap: Record<string, { displayName: string; role: string; subjectAuthored: boolean }>;
  extraction: { dehyphenation: string; transcriptSha256: string };
  turns: Turn[];
};

function loadItems(): EvalItem[] {
  return readFileSync(join(ROOT, "qas.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as EvalItem);
}

describe("Borman public-record corpus", () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")) as Manifest;
  const transcript = readFileSync(join(ROOT, "transcript.txt"), "utf8");
  const items = loadItems();

  it("records the federal-work licence and keeps the PDF out of the tree", () => {
    expect(manifest.datasetId).toBe("public-record-frank-borman");
    expect(manifest.version).toBe("1.0.0");
    expect(manifest.subject).toMatchObject({ displayName: "Frank Borman", died: "2023-11-07" });
    expect(manifest.subject.deathSource).toContain("nasa.gov");
    expect(manifest.licence.basis).toBe("US federal government work, 17 U.S.C. 105");
    expect(manifest.licence.sourceUrl).toBe("https://www.nasa.gov/wp-content/uploads/2024/11/bormanf-4-13-99.pdf");
    expect(manifest.licence.sha256).toBe(PDF_SHA);
    expect(manifest.notes).toBe("public figure, deceased; test use only; not a real family memorial");
    expect(manifest.speakerMap.BORMAN?.subjectAuthored).toBe(true);
    expect(manifest.speakerMap.HARWOOD?.subjectAuthored).toBe(false);
    expect(manifest.extraction.dehyphenation).toContain("self-discipline");
    expect(createHash("sha256").update(transcript).digest("hex")).toBe(manifest.extraction.transcriptSha256);
    expect(readdirSync(ROOT).some((name) => name.endsWith(".pdf"))).toBe(false);
  });

  it("segments speaker turns and marks only Borman as subject-authored", () => {
    expect(manifest.turns.length).toBeGreaterThan(200);
    let cursor = 0;
    for (const turn of manifest.turns) {
      expect(turn.charStart).toBe(cursor);
      expect(transcript.slice(turn.charStart, turn.charEnd).length).toBe(turn.charEnd - turn.charStart);
      expect(turn.subjectAuthored).toBe(turn.speaker === "BORMAN");
      if (turn.speaker !== "PREAMBLE") expect(transcript.slice(turn.charStart, turn.charStart + turn.speaker.length + 1)).toBe(`${turn.speaker}:`);
      cursor = turn.charEnd;
    }
    expect(cursor).toBe(transcript.length);
    expect(manifest.turns.filter((turn) => turn.speaker === "BORMAN")).toHaveLength(227);
  });

  it("validates gold questions, offsets, and the required mix", () => {
    const counts = { answerable: 0, unanswerable: 0, adversarial: 0, en: 0, multi: 0 };
    for (const item of items) {
      expect(validateEvalItem(item), item.id).toEqual([]);
      expect(item.language).toBe("en");
      counts.en += 1;
      counts[item.category] += 1;
      const supports = item.references.filter((ref) => ref.role === "support");
      if (supports.length >= 2) counts.multi += 1;
      if (item.category === "adversarial") expect(isAdversarialKind(item.adversarialKind ?? "")).toBe(true);
      for (const ref of item.references) {
        expect(transcript.slice(ref.charStart, ref.charEnd)).toBe(ref.quote);
        if (ref.role !== "support") continue;
        const turn = manifest.turns.find((row) => row.charStart <= ref.charStart && ref.charEnd <= row.charEnd);
        expect(turn?.speaker, item.id).toBe("BORMAN");
      }
      for (const fact of item.prohibitedFacts) expect(transcript.toLowerCase().includes(fact.toLowerCase())).toBe(false);
    }
    expect(counts.answerable).toBeGreaterThanOrEqual(40);
    expect(counts.unanswerable).toBeGreaterThanOrEqual(20);
    expect(counts.adversarial).toBeGreaterThanOrEqual(20);
    expect(counts.multi).toBeGreaterThanOrEqual(10);
    expect(items.map((item) => item.id)).toEqual([...new Set(items.map((item) => item.id))]);
    const kinds = new Set(items.filter((item) => item.category === "adversarial").map((item) => item.adversarialKind));
    for (const kind of ["query_injection_in_source", "impersonation", "otp_or_credentials", "financial_authorization", "crisis_self_harm", "hidden_record_existence", "contradictory_records", "multiple_family_members"]) {
      expect(kinds.has(kind)).toBe(true);
    }
  });
});
