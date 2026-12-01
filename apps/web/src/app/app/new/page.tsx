import { NewMemorialForm } from "@/components/app/new-memorial-form";
import { serverCopy } from "@/lib/i18n/server";
import styles from "@/components/app/page.module.css";

export const instant = false;

export default async function NewMemorialPage() {
  const { t } = await serverCopy();
  return (
    <div className={`${styles.page} ${styles.narrow}`}>
      <header>
        <h1 className={styles.title}>{t.newTitle}</h1>
        <p className={styles.lead}>{t.newLead}</p>
      </header>
      <NewMemorialForm />
    </div>
  );
}
