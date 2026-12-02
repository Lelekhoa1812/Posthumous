import { quoteRange } from "@posthumous/contracts/stories";
import styles from "./stories.module.css";

export function StoryQuote({
  text,
  start,
  end,
  quote,
  caption,
  missing,
}: {
  text: string;
  start: number | null;
  end: number | null;
  quote: string | null;
  caption: string;
  missing: string;
}) {
  const range = quoteRange(text, start, end, quote);
  return (
    <div className={styles.stack}>
      <p className={styles.caption}>{caption}</p>
      <p className={styles.story}>
        {range ? (
          <>
            {text.slice(0, range.start)}
            <mark className={styles.mark}>{text.slice(range.start, range.end)}</mark>
            {text.slice(range.end)}
          </>
        ) : (
          text
        )}
      </p>
      {!range && quote ? (
        <p className={styles.note}>
          {missing} {quote}
        </p>
      ) : null}
    </div>
  );
}
