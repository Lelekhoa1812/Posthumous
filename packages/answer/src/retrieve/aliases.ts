export type ApprovedAlias = {
  entityId: string;
  label: string;
  alias: string;
};

export type AliasExpansion = {
  text: string;
  rejectPhrases: string[];
};

type PhraseBag = { phrases: string[] };

function phraseKey(value: string): string {
  return value.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

function containsPhrase(haystack: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "iu").test(haystack);
}

/**
 * Longest approved phrase wins, so two people who share a short name stay apart.
 * The extra text is only for the candidate call. Reject phrases belong to the people who lost.
 */
export function expandAliases(query: string, rows: ApprovedAlias[]): AliasExpansion {
  const haystack = phraseKey(query);
  const byEntity = new Map<string, PhraseBag>();
  for (const row of rows) {
    const bag = byEntity.get(row.entityId) ?? { phrases: [] };
    for (const value of [row.label, row.alias]) {
      const key = phraseKey(value);
      if (key.length < 2 || bag.phrases.includes(key)) continue;
      bag.phrases.push(key);
    }
    byEntity.set(row.entityId, bag);
  }

  const hits: Array<{ entityId: string; phrase: string }> = [];
  for (const [entityId, bag] of byEntity) {
    for (const phrase of bag.phrases) {
      if (containsPhrase(haystack, phrase)) hits.push({ entityId, phrase });
    }
  }
  if (hits.length === 0) return { text: query, rejectPhrases: [] };

  const kept = new Set<string>();
  for (const hit of hits) {
    const dominated = hits.some(
      (other) =>
        other.entityId !== hit.entityId &&
        other.phrase.length > hit.phrase.length &&
        other.phrase.includes(hit.phrase),
    );
    if (!dominated) kept.add(hit.entityId);
  }

  const keptPhrases = [...kept].flatMap((id) => byEntity.get(id)?.phrases ?? []);
  const extras = keptPhrases.filter((phrase) => !containsPhrase(haystack, phrase));
  const rejectPhrases: string[] = [];
  for (const [entityId, bag] of byEntity) {
    if (kept.has(entityId)) continue;
    for (const phrase of bag.phrases) {
      if (keptPhrases.some((keptPhrase) => keptPhrase.includes(phrase))) continue;
      rejectPhrases.push(phrase);
    }
  }
  const text = extras.length === 0 ? query : `${query} ${extras.join(" ")}`;
  return { text, rejectPhrases };
}

export function textHasPhrase(text: string, phrase: string): boolean {
  return containsPhrase(phraseKey(text), phraseKey(phrase));
}
