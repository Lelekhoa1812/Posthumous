"use client";

import { useState } from "react";
import { api } from "@/lib/client-api";
import type { TalkCopy } from "@/lib/i18n/talk";
import { feedbackAlreadyNoted } from "@/lib/talk/feedback-noted";
import { liveStatusText } from "@/lib/talk/live-region";
import styles from "./talk.module.css";

type Reason = "WRONG_FACT" | "NOT_WHAT_I_ASKED" | "UPSETTING" | "OTHER";
type Phase = "idle" | "sending" | "thanked" | "failed";

/**
 * Per-answer feedback: "this helped" or "this isn't right" plus one reason from a closed list. It sends a rating and a
 * reason only, never the question or the answer and never free text (Invariant 7). A failed send keeps the buttons so
 * the person can try again; the reply itself is never affected.
 */
export function TurnFeedback({
  sessionId,
  requestId,
  copy,
  rating,
}: {
  sessionId: string;
  requestId: string;
  copy: TalkCopy;
  rating?: "HELPFUL" | "NOT_RIGHT";
}) {
  const [phase, setPhase] = useState<Phase>(feedbackAlreadyNoted(rating) ? "thanked" : "idle");
  // True once "this isn't right" is chosen; stays true through a send and a failed send so the reasons remain.
  const [asking, setAsking] = useState(false);

  async function send(rating: "HELPFUL" | "NOT_RIGHT", reason?: Reason) {
    setPhase("sending");
    const result = await api(`/talk/${sessionId}/feedback`, {
      json: { requestId, rating, ...(reason ? { reason } : {}), ...(rating === "NOT_RIGHT" ? { share: true } : {}) },
    });
    setPhase(result.ok ? "thanked" : "failed");
  }

  const thanks = liveStatusText(phase === "thanked", copy.feedbackThanks);
  const busy = phase === "sending";
  return (
    <>
      <p className={styles.feedbackNote} role="status">
        {thanks}
      </p>
      {phase === "thanked" ? null : (
        <div className={styles.feedback} role="group" aria-label={copy.feedbackLabel}>
          {asking ? (
            <>
              <span className={styles.feedbackNote}>{copy.feedbackShareNote}</span>
              <span className={styles.feedbackPrompt}>{copy.feedbackWhy}</span>
              {(
                [
                  ["WRONG_FACT", copy.feedbackWrongFact],
                  ["NOT_WHAT_I_ASKED", copy.feedbackNotWhatIAsked],
                  ["UPSETTING", copy.feedbackUpsetting],
                  ["OTHER", copy.feedbackOther],
                ] as const
              ).map(([reason, label]) => (
                <button key={reason} type="button" className={`${styles.chip} ${styles.control}`} disabled={busy} onClick={() => void send("NOT_RIGHT", reason)}>
                  {label}
                </button>
              ))}
            </>
          ) : (
            <>
              <button type="button" className={`${styles.chip} ${styles.control}`} disabled={busy} onClick={() => void send("HELPFUL")}>
                {copy.feedbackHelpful}
              </button>
              <button type="button" className={`${styles.chip} ${styles.control}`} disabled={busy} onClick={() => setAsking(true)}>
                {copy.feedbackNotRight}
              </button>
            </>
          )}
          {phase === "failed" ? (
            <span className={styles.feedbackNote} role="alert">
              {copy.feedbackFailed}
            </span>
          ) : null}
        </div>
      )}
    </>
  );
}
