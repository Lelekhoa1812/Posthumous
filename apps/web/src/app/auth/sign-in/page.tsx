import { AuthFrame } from "../auth-frame";
import { CredentialsForm } from "../credentials-form";
import styles from "../auth.module.css";

export const metadata = {
  title: "Sign in",
};

export default function SignInPage() {
  return (
    <AuthFrame
      sentence={
        <>
          Welcome back. <em>Your family&rsquo;s memorial is here when you are.</em>
        </>
      }
      support="Only family you invite can visit."
    >
      <header className={styles.intro}>
        <h1 id="auth-heading" className={styles.heading}>
          Sign in
        </h1>
        <p className={styles.lead}>Visit the memorials your family keeps.</p>
      </header>
      <CredentialsForm mode="sign-in" />
    </AuthFrame>
  );
}
