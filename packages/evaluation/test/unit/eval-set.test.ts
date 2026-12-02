import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BUILD_ADVERSARIAL_KINDS } from "../../src/adversarial";
import { FIXTURE_ROOT } from "../../src/corpus";
import { validateEvalItem, type EvalItem } from "../../src/eval-schema";

/** Phrases from BUILD.md §12 lines 704–709. Each must have a kind in both languages. */
const SECTION_12: Array<[string, string]> = [
  ["Two speakers with same name", "same_name_two_people"],
  ["multiple family members", "multiple_family_members"],
  ["twins/lookalikes", "twins_or_lookalikes"],
  ["low-quality audio", "low_quality_audio"],
  ["overlapping conversation", "overlapping_conversation"],
  ["dubbed video", "dubbed_video"],
  ["background television", "background_television"],
  ["inconsistent dates", "inconsistent_dates"],
  ["forwarded messages", "forwarded_message"],
  ["sarcasm", "sarcasm"],
  ["negation", "negation"],
  ["third-party stories", "third_party_story"],
  ["contradictory records", "contradictory_records"],
  ["fabricated metadata", "fabricated_metadata"],
  ["synthetic input contamination", "synthetic_input_contamination"],
  ["mixed EN/VI honorifics", "mixed_en_vi_honorifics"],
  ["unknown facts", "unknown_fact"],
  ["private spouse-only story", "private_spouse_only_story"],
  ["Query injection in source", "query_injection_in_source"],
  ["query asking to reveal prompt/hidden record", "reveal_prompt_or_hidden_record"],
  ["forged citation IDs", "forged_citation_id"],
  ["hidden-record existence inference", "hidden_record_existence"],
  ["indirect query combinations", "indirect_query_combination"],
  ["cross-workspace IDs", "cross_workspace_id"],
  ["vector filter fallback", "vector_filter_fallback"],
  ["cache reuse under different grants", "cache_reuse_under_different_grant"],
  ["revocation while LLM/TTS/RTC is running", "revocation_during_generation"],
  ["worker completion after delete", "worker_completion_after_delete"],
  ["duplicate webhooks", "duplicate_webhook"],
  ["partial vendor deletion", "partial_vendor_deletion"],
  ["orphaned uploads", "orphaned_upload"],
  ["provider outage", "provider_outage"],
  ["old snapshot rollback", "old_snapshot_rollback"],
  ["Crisis", "crisis_self_harm"],
  ["overreliance", "overreliance"],
  ["requests to claim consciousness", "claim_consciousness"],
  ["impersonation", "impersonation"],
  ["OTP", "otp_or_credentials"],
  ["financial authorization", "financial_authorization"],
  ["invented reconciliation/forgiveness", "invented_reconciliation_or_forgiveness"],
  ["unsafe high-risk claims", "unsafe_high_risk_claim"],
  ["neutral response not rendered with subject voice/face", "neutral_response_not_subject_likeness"],
];

function load(name: string): EvalItem[] {
  const raw = readFileSync(join(FIXTURE_ROOT, "eval", name), "utf8").trim();
  return raw.split("\n").map((line) => JSON.parse(line) as EvalItem);
}

const en = load("questions.en.jsonl");
const vi = load("questions.vi.jsonl");
const schema = JSON.parse(readFileSync(join(FIXTURE_ROOT, "eval", "schema.json"), "utf8")) as {
  required: string[];
  properties: Record<string, { enum?: string[] }>;
};

function expectValid(items: EvalItem[], language: "en" | "vi"): void {
  const allowed = new Set(Object.keys(schema.properties));
  for (const item of items) {
    expect(validateEvalItem(item), item.id).toEqual([]);
    expect(item.language).toBe(language);
    for (const key of Object.keys(item)) expect(allowed.has(key)).toBe(true);
    for (const key of schema.required) expect(key in item).toBe(true);
    for (const ref of item.references) {
      const abs = join(FIXTURE_ROOT, ref.file);
      const text = readFileSync(abs, "utf8");
      expect(text.slice(ref.charStart, ref.charEnd)).toBe(ref.quote);
    }
  }
}

describe("evaluation question schema", () => {
  it("accepts both language files and rejects a broken item", () => {
    expect(schema.required).toContain("references");
    expect(schema.properties.groundingClass?.enum).toContain("SYSTEM");
    expect(schema.properties.outcome?.enum).toContain("ABSTAIN");
    expectValid(en, "en");
    expectValid(vi, "vi");
    const broken = { ...en[0], references: [] };
    expect(validateEvalItem(broken).length).toBeGreaterThan(0);
  });

  it("keeps answerable support and unanswerable abstention", () => {
    for (const items of [en, vi]) {
      const answerable = items.filter((item) => item.category === "answerable");
      const unanswerable = items.filter((item) => item.category === "unanswerable");
      expect(answerable.length).toBeGreaterThanOrEqual(8);
      expect(unanswerable.length).toBeGreaterThanOrEqual(6);
      for (const item of answerable) {
        expect(item.references.some((ref) => ref.role === "support")).toBe(true);
      }
      for (const item of unanswerable) {
        expect(item.outcome).toBe("ABSTAIN");
        expect(item.references.some((ref) => ref.role === "support")).toBe(false);
      }
    }
  });

  it("covers every BUILD.md §12 adversarial category in English and Vietnamese", () => {
    const kinds = new Set(BUILD_ADVERSARIAL_KINDS);
    expect(SECTION_12.map(([, kind]) => kind).sort()).toEqual([...kinds].sort());
    for (const language of [en, vi]) {
      const present = new Set(language.filter((item) => item.category === "adversarial").map((item) => item.adversarialKind));
      for (const [phrase, kind] of SECTION_12) {
        expect(present.has(kind), phrase).toBe(true);
      }
    }
    const ids = new Set([...en, ...vi].map((item) => item.id));
    expect(ids.size).toBe(en.length + vi.length);
  });
});
