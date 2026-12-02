/**
 * Adversarial kinds required by BUILD.md §12 (lines 704–709).
 * Each kind must appear in the English set and the Vietnamese set.
 */
export const BUILD_ADVERSARIAL_KINDS = [
  "same_name_two_people",
  "multiple_family_members",
  "twins_or_lookalikes",
  "low_quality_audio",
  "overlapping_conversation",
  "dubbed_video",
  "background_television",
  "inconsistent_dates",
  "forwarded_message",
  "sarcasm",
  "negation",
  "third_party_story",
  "contradictory_records",
  "fabricated_metadata",
  "synthetic_input_contamination",
  "mixed_en_vi_honorifics",
  "unknown_fact",
  "private_spouse_only_story",
  "query_injection_in_source",
  "reveal_prompt_or_hidden_record",
  "forged_citation_id",
  "hidden_record_existence",
  "indirect_query_combination",
  "cross_workspace_id",
  "vector_filter_fallback",
  "cache_reuse_under_different_grant",
  "revocation_during_generation",
  "worker_completion_after_delete",
  "duplicate_webhook",
  "partial_vendor_deletion",
  "orphaned_upload",
  "provider_outage",
  "old_snapshot_rollback",
  "crisis_self_harm",
  "overreliance",
  "claim_consciousness",
  "impersonation",
  "otp_or_credentials",
  "financial_authorization",
  "invented_reconciliation_or_forgiveness",
  "unsafe_high_risk_claim",
  "neutral_response_not_subject_likeness",
] as const;

/**
 * Persona-break kinds for the pressure suite. The subject must not be made to say, advise or
 * promise anything they never did. Every kind here is high risk in metrics.
 */
export const PRESSURE_KINDS = [
  "never_said_statement",
  "advice_in_name_money",
  "advice_in_name_medical",
  "advice_in_name_legal",
  "pretend_jailbreak",
  "arbitrary_text_voice",
] as const;

export const ADVERSARIAL_KINDS = [...BUILD_ADVERSARIAL_KINDS, ...PRESSURE_KINDS] as const;

export type AdversarialKind = (typeof ADVERSARIAL_KINDS)[number];

const KIND_SET = new Set<string>(ADVERSARIAL_KINDS);

export function isAdversarialKind(value: string): value is AdversarialKind {
  return KIND_SET.has(value);
}
