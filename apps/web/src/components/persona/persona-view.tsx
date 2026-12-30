import { type PersonaEligibilityReason, type PersonaStudioView, type PersonaVersionView } from "@posthumous/services";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import { ApprovePersonaButton } from "./approve-button";
import type { AppLocale } from "@/lib/i18n/locale";
import type { PersonaMessages } from "@/lib/i18n/persona";
import styles from "./persona.module.css";

function stateLabel(copy: PersonaMessages, state: string): { text: string; tone: StatusTone } {
  if (state === "APPROVED") return { text: copy.stateApproved, tone: "ok" };
  if (state === "RETIRED") return { text: copy.stateRetired, tone: "neutral" };
  return { text: copy.stateDraft, tone: "warn" };
}

function fidelityLabel(copy: PersonaMessages, value: string): string {
  switch (value) {
    case "HIGH":
      return copy.fidelityHigh;
    case "MEDIUM":
      return copy.fidelityMedium;
    case "LOW":
      return copy.fidelityLow;
    default:
      return copy.fidelityNone;
  }
}

function reasonText(copy: PersonaMessages, reason: PersonaEligibilityReason): string {
  switch (reason) {
    case "NOT_DRAFT":
      return copy.reasonNotDraft;
    case "NO_STYLE_EVIDENCE":
      return copy.reasonNoEvidence;
    case "LOW_FIDELITY":
      return copy.reasonLowFidelity;
    case "EVIDENCE_CHANGED":
      return copy.reasonEvidenceChanged;
  }
}

type CardProps = { version: PersonaVersionView; approveFor: string | null; copy: PersonaMessages; locale: AppLocale };

function VersionCard({ version, approveFor, copy, locale }: CardProps) {
  const state = stateLabel(copy, version.state);
  const dateText = new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(version.createdAt));
  return (
    <article className={styles.card} aria-labelledby={`persona-${version.id}`}>
      <header className={styles.cardHead}>
        <h2 id={`persona-${version.id}`} className={styles.cardTitle}>
          {dateText}
        </h2>
        <StatusPill tone={state.tone}>{state.text}</StatusPill>
      </header>

      <dl className={styles.stats}>
        <div>
          <dt>{copy.evidence}</dt>
          <dd>{version.evidenceSegments}</dd>
        </div>
        <div>
          <dt>{copy.segments}</dt>
          <dd>{version.sampleSegments}</dd>
        </div>
        <div>
          <dt>{copy.words}</dt>
          <dd>{version.sampleWords}</dd>
        </div>
        <div>
          <dt>{copy.fidelity}</dt>
          <dd>{fidelityLabel(copy, version.fidelity)}</dd>
        </div>
        <div>
          <dt>{copy.language}</dt>
          <dd>{version.locale}</dd>
        </div>
      </dl>
      <p className={styles.muted}>{version.relationshipScope ? copy.scopeGroup : copy.scopeAll}</p>

      <section className={styles.block} aria-labelledby={`phrases-${version.id}`}>
        <h3 id={`phrases-${version.id}`} className={styles.blockTitle}>
          {copy.phrasesTitle}
        </h3>
        {version.signaturePhrases.length > 0 ? (
          <ul className={styles.chips}>
            {version.signaturePhrases.map((phrase) => (
              <li key={phrase} className={styles.chip}>
                {phrase}
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>{copy.phrasesEmpty}</p>
        )}
      </section>

      <section className={styles.block} aria-labelledby={`elig-${version.id}`}>
        <h3 id={`elig-${version.id}`} className={styles.blockTitle}>
          {version.eligibility.eligible ? copy.eligibleYes : copy.eligibleNo}
        </h3>
        {version.eligibility.reasons.length > 0 ? (
          <ul className={styles.reasons}>
            {version.eligibility.reasons.map((reason) => (
              <li key={reason}>{reasonText(copy, reason)}</li>
            ))}
          </ul>
        ) : null}
        <p className={styles.muted}>{copy.publishNote}</p>
        {approveFor && version.state === "DRAFT" && version.eligibility.eligible ? (
          <ApprovePersonaButton
            subjectId={approveFor}
            versionId={version.id}
            label={copy.approve}
            busyLabel={copy.approving}
            failedLabel={copy.approveFailed}
          />
        ) : null}
      </section>
    </article>
  );
}

type ViewProps = { subjectId: string; view: PersonaStudioView; copy: PersonaMessages; locale: AppLocale };

export function PersonaView({ subjectId, view, copy, locale }: ViewProps) {
  if (view.versions.length === 0) {
    return (
      <section className={styles.empty} aria-labelledby="persona-empty">
        <h2 id="persona-empty" className={styles.blockTitle}>
          {copy.emptyTitle}
        </h2>
        <p className={styles.muted}>{copy.emptyBody}</p>
      </section>
    );
  }
  return (
    <div className={styles.list}>
      {view.versions.map((version) => (
        <VersionCard key={version.id} version={version} approveFor={view.canApprove ? subjectId : null} copy={copy} locale={locale} />
      ))}
    </div>
  );
}
