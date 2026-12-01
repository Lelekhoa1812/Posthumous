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
          Welcome back. <em>Their voice is waiting for you.</em>
        </>
      }
      support="Come in when you are ready."
    >
      <header className={styles.intro}>
        <h1 id="auth-heading" className={styles.heading}>
          Sign in
        </h1>
        <p className={styles.lead}>Sign in to visit the memorials your family keeps.</p>
      </header>
      <CredentialsForm mode="sign-in" />
    </AuthFrame>
  );
}
