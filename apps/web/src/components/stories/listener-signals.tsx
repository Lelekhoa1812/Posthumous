import type { KeeperSignal } from "@posthumous/services";
import type { StoriesCopy } from "@/lib/i18n/stories";
import styles from "./stories.module.css";

/** What listeners shared or were told the keeper would see. Read only: the fix is a new or corrected story. */
export function ListenerSignals({ signals, copy }: { signals: KeeperSignal[]; copy: StoriesCopy }) {
  if (signals.length === 0) return null;
  const reasons: Record<string, string> = {
    WRONG_FACT: copy.reasonWrongFact,
    NOT_WHAT_I_ASKED: copy.reasonNotAsked,
    UPSETTING: copy.reasonUpsetting,
    OTHER: copy.reasonOther,
  };
  return (
    <section aria-labelledby="from-listeners" className={styles.stack}>
      <h2 id="from-listeners">{copy.listenersTitle}</h2>
      <p className={styles.caption}>{copy.listenersLead}</p>
      <ul className={styles.list}>
        {signals.map((signal) => (
          <li key={`${signal.kind}:${signal.at}:${signal.question}`} className={styles.item}>
            <p className={styles.caption}>
              {signal.kind === "UNANSWERED" ? copy.listenersUnanswered : copy.listenersNotRight}
              {signal.reason && reasons[signal.reason] ? `: ${reasons[signal.reason]}` : ""}
            </p>
            <p className={styles.itemTitle}>{signal.question}</p>
            {signal.answer.length > 0 ? (
              <p>
                <span className={styles.caption}>{copy.listenersAnswered} </span>
                {signal.answer.join(" ")}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
