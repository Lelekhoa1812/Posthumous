import { AuthFrame } from "../auth-frame";
import { CredentialsForm } from "../credentials-form";
import styles from "../auth.module.css";

export const metadata = {
  title: "Create your account",
};

export default function SignUpPage() {
  return (
    <AuthFrame
      sentence={
        <>
          Begin a memorial <em>for someone you love, or for yourself.</em>
        </>
      }
      support="This stays with your family."
    >
      <header className={styles.intro}>
        <h1 id="auth-heading" className={styles.heading}>
          Create your account
        </h1>
        <p className={styles.lead}>It takes a minute. You can add recordings and stories after.</p>
      </header>
      <CredentialsForm mode="sign-up" />
    </AuthFrame>
  );
}
