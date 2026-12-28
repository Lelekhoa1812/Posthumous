"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import type { TalkCopy } from "@/lib/i18n/talk";
import styles from "./talk.module.css";

type Memory = { remember: boolean; earlier: string[] };

/**
 * The listener's choice to be remembered, and, before they have asked anything, what they asked last time. Off until
 * they turn it on. A failed load shows nothing, so the room works the same without it.
 */
export function VisitMemory({
  sessionId,
  copy,
  showEarlier,
  onAsk,
  askBlocked = false,
}: {
  sessionId: string;
  copy: TalkCopy;
  showEarlier: boolean;
  onAsk: (question: string) => void;
  askBlocked?: boolean;
}) {
  const [memory, setMemory] = useState<Memory | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void api<Memory>(`/talk/${sessionId}/memory`).then((result) => {
      if (live && result.ok) setMemory(result.data);
    });
    return () => {
      live = false;
    };
  }, [sessionId]);

  async function choose(remember: boolean) {
    setFailed(false);
    const result = await api<Memory>(`/talk/${sessionId}/memory`, { json: { remember } });
    if (result.ok) setMemory(result.data);
    else setFailed(true);
  }

  if (!memory) return null;
  return (
    <div className={styles.memory}>
      {showEarlier && memory.earlier.length > 0 ? (
        <>
          <span className={styles.feedbackPrompt}>{copy.lastAsked}</span>
          <ul className={styles.chips} aria-label={copy.lastAsked}>
            {memory.earlier.map((question) => (
              <li key={question}>
                <button type="button" className={`${styles.chip} ${styles.control}`} disabled={askBlocked} onClick={() => onAsk(question)}>
                  {question}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p className={styles.memoryChoice} role="status">
        {memory.remember ? <span>{copy.rememberOn}</span> : null}
        <button type="button" className={`${styles.chip} ${styles.control}`} onClick={() => void choose(!memory.remember)}>
          {memory.remember ? copy.forget : copy.rememberOffer}
        </button>
        {failed ? <span role="alert">{copy.memoryFailed}</span> : null}
      </p>
    </div>
  );
}
