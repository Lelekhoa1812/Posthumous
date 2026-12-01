import { CredentialsForm } from "../credentials-form";

export const metadata = {
  title: "Create account",
};

export default function SignUpPage() {
  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <header style={{ display: "grid", gap: "0.35rem" }}>
        <h1 style={{ margin: 0, fontFamily: "var(--ph-font-display)", fontSize: "1.75rem", fontWeight: 500 }}>
          Create account
        </h1>
        <p style={{ margin: 0, color: "var(--ph-muted)", lineHeight: 1.5 }}>
          Adult subjects and invited family members only. Enrollment records consent before capture begins.
        </p>
      </header>
      <CredentialsForm mode="sign-up" />
    </div>
  );
}