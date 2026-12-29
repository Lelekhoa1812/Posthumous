import { ServiceError, loadExecutorConsole } from "@posthumous/services";
import { notFound } from "next/navigation";
import pageStyles from "@/components/app/page.module.css";
import { ExecutorView } from "@/components/executor/executor-view";
import { requireActor } from "@/lib/auth/server";
import { executorCopy } from "@/lib/i18n/executor";
import { serverCopy } from "@/lib/i18n/server";
import { loadMemorial } from "@/lib/memorial-data";

export const instant = false;

const STEWARD_ROLES = ["OWNER", "SUBJECT", "EXECUTOR"];

/** Stewards only. Other members get a 404, and the service repeats the same role check. */
export default async function ExecutorConsolePage({ params }: PageProps<"/app/m/[subjectId]/executor">) {
  const { subjectId } = await params;
  const memorial = await loadMemorial(subjectId);
  const isSteward = memorial.canManage || memorial.roles.some((role) => STEWARD_ROLES.includes(role));
  if (!isSteward) notFound();

  const actor = await requireActor();
  const { locale } = await serverCopy();
  const copy = executorCopy(locale);

  let view;
  try {
    view = await loadExecutorConsole({ accountId: actor.accountId }, subjectId);
  } catch (err) {
    if (err instanceof ServiceError && (err.code === "not_found" || err.code === "forbidden")) notFound();
    throw err;
  }

  return (
    <div className={pageStyles.page}>
      <header className={pageStyles.head}>
        <div>
          <h1 className={pageStyles.title}>{copy.title}</h1>
          <p className={pageStyles.lead}>{copy.lead}</p>
        </div>
      </header>
      <ExecutorView view={view} copy={copy} locale={locale} />
    </div>
  );
}
