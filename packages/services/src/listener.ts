import { sql, withActor } from "@posthumous/db";
import { ServiceError } from "./errors";
import { STORY_TOPICS } from "./story-topics";
import type { ServiceActor } from "./types";

/** One thing a listener chose, or was told, the keeper may read. It never says who asked. */
export type KeeperSignal = {
  kind: "NOT_RIGHT" | "UNANSWERED";
  at: string;
  question: string;
  /** What was answered, line by line. Empty for an unanswered question. */
  answer: string[];
  reason: string | null;
};

export type StoryPrompt = { source: "asked" | "topic"; question: string };
export type VisitMemory = { remember: boolean; earlier: string[] };

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const EARLIER_SHOWN = 3;

function answerLines(output: unknown): string[] {
  const envelope = (output as { envelope?: { utterances?: unknown } } | null)?.envelope;
  if (!Array.isArray(envelope?.utterances)) return [];
  const lines = envelope.utterances as Array<{ text?: unknown; retold?: unknown }>;
  // The order the listener saw: the retold sentence first, then the person's own words.
  return [...lines.filter((line) => line.retold), ...lines.filter((line) => !line.retold)].flatMap((line) =>
    typeof line.text === "string" && line.text ? [line.text] : [],
  );
}

/** The same question asked twice is one gap, so later copies are dropped. */
function distinct<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item).normalize("NFC").toLowerCase().replace(/[\s?.!]+/g, " ").trim();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Flagged answers and unanswered questions for a memorial. The database returns nothing to anyone who does not keep it. */
export async function keeperSignals(actor: ServiceActor, subjectId: string): Promise<KeeperSignal[]> {
  const rows = await withActor(actor, async (tx) =>
    (
      await sql<{ kind: "NOT_RIGHT" | "UNANSWERED"; at: Date; question: string; output: unknown; reason: string | null }>`
        select kind, at, question, output, reason from app.keeper_listener_signals(${subjectId}::uuid)
      `.execute(tx)
    ).rows,
  );
  return distinct(rows, (row) => `${row.kind} ${row.question}`).map((row) => ({
    kind: row.kind,
    at: new Date(row.at).toISOString(),
    question: row.question,
    answer: answerLines(row.output),
    reason: row.reason,
  }));
}

/**
 * One question a week to nudge the family to record more: the newest question the stories could not answer, else a life
 * topic no published story mentions yet. No model is called and nothing is stored.
 */
export async function storyPrompt(actor: ServiceActor, subjectId: string, locale: "en" | "vi", now: Date = new Date()): Promise<StoryPrompt | null> {
  const asked = (await keeperSignals(actor, subjectId)).find((signal) => signal.kind === "UNANSWERED");
  if (asked) return { source: "asked", question: asked.question };
  const open = await withActor(actor, async (tx) => {
    const covered = await sql<{ n: number }>`
      select t.n::int as n from unnest(${STORY_TOPICS.map((topic) => topic.covered)}::text[]) with ordinality as t(pattern, n)
      where exists (select 1 from retrieval_units u where u.subject_id = ${subjectId}::uuid and u.state = 'ACTIVE' and u.text ~* t.pattern)
    `.execute(tx);
    const taken = new Set(covered.rows.map((row) => row.n - 1));
    return STORY_TOPICS.filter((_, index) => !taken.has(index));
  });
  if (open.length === 0) return null;
  const topic = open[Math.floor(now.getTime() / WEEK_MS) % open.length]!;
  return { source: "topic", question: topic[locale] };
}

async function ownSession(actor: ServiceActor, sessionId: string): Promise<{ subject_id: string; remember: boolean }> {
  const row = await withActor(actor, (tx) =>
    tx.selectFrom("sessions").select(["subject_id", "remember"]).where("id", "=", sessionId).where("viewer_id", "=", actor.accountId).executeTakeFirst(),
  );
  if (!row) throw new ServiceError("not_found", "session_not_found");
  return row;
}

/** Whether this listener asked to be remembered here, and what they asked on earlier visits if so. Only their own. */
export async function visitMemory(actor: ServiceActor, sessionId: string): Promise<VisitMemory> {
  const session = await ownSession(actor, sessionId);
  if (!session.remember) return { remember: false, earlier: [] };
  const rows = await withActor(actor, (tx) =>
    tx
      .selectFrom("turns")
      .innerJoin("sessions", "sessions.id", "turns.session_id")
      .select("turns.input_text")
      .where("sessions.viewer_id", "=", actor.accountId)
      .where("sessions.subject_id", "=", session.subject_id)
      .where("sessions.remember", "=", true)
      .where("sessions.id", "<>", sessionId)
      .where("turns.state", "=", "COMMITTED")
      // Questions about their life only: never a safety reply, a greeting or an ask-back.
      .where("turns.response_class", "in", ["ANSWER", "PARTIAL", "ABSTAIN"])
      .where("turns.input_text", "is not", null)
      .orderBy("turns.committed_at", "desc")
      .limit(12)
      .execute(),
  );
  const questions = rows.flatMap((row) => (row.input_text?.trim() ? [row.input_text.trim()] : []));
  return { remember: true, earlier: distinct(questions, (question) => question).slice(0, EARLIER_SHOWN) };
}

/** Turning memory on starts with this visit. Turning it off forgets: no visit, past or present, is used again. */
export async function setVisitMemory(actor: ServiceActor, sessionId: string, remember: boolean): Promise<VisitMemory> {
  const session = await ownSession(actor, sessionId);
  await withActor(actor, (tx) => {
    let update = tx.updateTable("sessions").set({ remember }).where("viewer_id", "=", actor.accountId).where("subject_id", "=", session.subject_id);
    if (remember) update = update.where("id", "=", sessionId);
    return update.execute();
  });
  return visitMemory(actor, sessionId);
}
