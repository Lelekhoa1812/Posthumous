import { requireActor } from "@/lib/auth/server";
import { PasskeyPanel } from "@/components/passkeys/passkey-panel";
import styles from "@/components/app/page.module.css";

export const instant = false;

/** Sign-in security for the signed-in account: passkeys as a second factor for sensitive changes (ADR 0012). */
export default async function SecurityPage() {
  await requireActor();
  return (
    <div className={styles.page}>
      <PasskeyPanel />
    </div>
  );
}
