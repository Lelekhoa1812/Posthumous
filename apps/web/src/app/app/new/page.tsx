import { NewMemorialForm } from "@/components/app/new-memorial-form";
import { serverCopy } from "@/lib/i18n/server";
import styles from "@/components/app/page.module.css";

export const instant = false;

export default async function NewMemorialPage() {
  const { t } = await serverCopy();
  return (
    <div className={`${styles.page} ${styles.narrow}`}>
      <header className={`${styles.hero} ${styles.band}`}>
        <h1 className={styles.heroName}>{t.newTitle}</h1>
        <p className={styles.heroLead}>{t.newLead}</p>
      </header>
      <NewMemorialForm />
    </div>
  );
}
