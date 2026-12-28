/**
 * Retrieval deadline for a talk turn. On Vercel the function runs beside the database (cle1, us-east-2), so the
 * product budget of 1.5 s applies. Off Vercel (local dev, integration tests from another region) the round trips
 * alone take seconds, so the default is 8 s. ANSWER_RETRIEVE_MS overrides either.
 */
export function talkRetrieveMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.ANSWER_RETRIEVE_MS);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return env.VERCEL ? 1_500 : 8_000;
}
