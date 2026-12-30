import type { PersonaStudioView } from "@posthumous/services";
import type { PersonaMessages } from "@/lib/i18n/persona";
import styles from "./persona.module.css";

function fidelityText(copy: PersonaMessages, value: string): string {
  if (value === "HIGH") return copy.fidelityHigh;
  if (value === "MEDIUM") return copy.fidelityMedium;
  if (value === "LOW") return copy.fidelityLow;
  return copy.fidelityNone;
}

/** What material exists, and how the style would read for each group. */
export function StudioSummary({ view, copy }: { view: PersonaStudioView; copy: PersonaMessages }) {
  const { coverage } = view;
  const counts: Array<[string, number | string]> = [
    [copy.coverageStories, coverage.stories],
    [copy.coverageCaptured, coverage.capturedAnswers],
    [copy.coveragePassages, coverage.passages.total],
    [copy.coverageEnglish, coverage.passages.en],
    [copy.coverageVietnamese, coverage.passages.vi],
    [copy.coverageImages, coverage.files.image],
    [copy.coverageAudio, coverage.files.audio],
    [copy.coverageVideo, coverage.files.video],
    [copy.coverageDocuments, coverage.files.document],
    [copy.coverageVoice, coverage.voice ? copy.yes : copy.no],
  ];
  return (
    <>
      <section className={styles.card} aria-labelledby="persona-coverage">
        <h2 id="persona-coverage" className={styles.blockTitle}>
          {copy.coverageTitle}
        </h2>
        <dl className={styles.stats}>
          {counts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p className={styles.muted}>{copy.coverageNote}</p>
      </section>

      <section className={styles.card} aria-labelledby="persona-profiles">
        <h2 id="persona-profiles" className={styles.blockTitle}>
          {copy.profilesTitle}
        </h2>
        <p className={styles.muted}>{copy.profilesNote}</p>
        <ul className={styles.profiles}>
          {view.profiles.map((profile) => (
            <li key={profile.audienceId ?? "everyone"}>
              <h3 className={styles.profileName}>{profile.name ?? copy.profileEveryone}</h3>
              <p className={styles.muted}>
                {copy.segments}: {profile.passages} · {copy.fidelity}: {profile.passages > 0 ? fidelityText(copy, profile.fidelity) : copy.profileNone}
              </p>
              {profile.addressTerms.length > 0 ? (
                <p className={styles.muted}>
                  {copy.profileAddress}: {profile.addressTerms.join(", ")}
                </p>
              ) : null}
              {profile.signaturePhrases.length > 0 ? (
                <p className={styles.muted}>
                  {copy.phrasesTitle}: {profile.signaturePhrases.join(", ")}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
