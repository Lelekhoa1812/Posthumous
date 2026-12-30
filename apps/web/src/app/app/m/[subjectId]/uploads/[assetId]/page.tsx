import { getAssetStatus, ServiceError } from "@posthumous/services";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { loadStoryPage } from "@/components/stories/load";
import pageStyles from "@/components/app/page.module.css";
import { ButtonLink } from "@/components/ui/button";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import { requireActor } from "@/lib/auth/server";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { uploadStateLabel, uploadsCopy } from "@/lib/i18n/uploads";

export const instant = false;

const TONE: Record<string, StatusTone> = {
  UPLOADING: "neutral",
  QUARANTINED: "neutral",
  REVIEW_REQUIRED: "warn",
  APPROVED: "ok",
  REJECTED: "danger",
  FAILED: "danger",
};

export default async function UploadStatusPage({
  params,
}: {
  params: Promise<{ subjectId: string; assetId: string }>;
}) {
  const { subjectId, assetId } = await params;
  const { memorial } = await loadStoryPage(subjectId, "add");
  const actor = await requireActor();
  let status;
  try {
    status = await getAssetStatus({ accountId: actor.accountId }, subjectId, assetId);
  } catch (err) {
    if (err instanceof ServiceError && err.code === "not_found") notFound();
    throw err;
  }
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  const copy = uploadsCopy(locale);
  return (
    <div className={pageStyles.page} lang={locale === "vi-VN" ? "vi" : "en"}>
      <header className={pageStyles.head}>
        <div>
          <p className={pageStyles.eyebrow}>{memorial.displayName}</p>
          <h1 className={pageStyles.title}>{copy.statusTitle}</h1>
          <p className={pageStyles.lead}>{copy.statusLead}</p>
        </div>
      </header>
      <p>
        <StatusPill tone={TONE[status.state] ?? "neutral"}>{uploadStateLabel(copy, status.state)}</StatusPill>
      </p>
      {status.state === "QUARANTINED" ? <p>{copy.quarantinedNote}</p> : null}
      {status.failureCode && status.failureCode in copy.failures ? (
        <p>{copy.failures[status.failureCode as keyof typeof copy.failures]}</p>
      ) : null}
      {status.contentSha256 ? (
        <p>
          {copy.checksum}: <code>{status.contentSha256}</code>
        </p>
      ) : null}
      <ButtonLink href={`/app/m/${subjectId}/uploads`} variant="ghost">
        {copy.backToFiles}
      </ButtonLink>
    </div>
  );
}
