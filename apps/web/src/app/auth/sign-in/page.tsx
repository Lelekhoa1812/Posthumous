import { CredentialsForm } from "../credentials-form";

export const metadata = {
  title: "Sign in",
};

export default function SignInPage() {
  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <header style={{ display: "grid", gap: "0.35rem" }}>
        <h1 style={{ margin: 0, fontFamily: "var(--ph-font-display)", fontSize: "1.75rem", fontWeight: 500 }}>
          Sign in
        </h1>
        <p style={{ margin: 0, color: "var(--ph-muted)", lineHeight: 1.5 }}>
          Access your private workspace. Memorial answers always show AI disclosure and citations.
        </p>
      </header>
      <CredentialsForm mode="sign-in" />
    </div>
  );
}