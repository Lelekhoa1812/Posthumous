import { CredentialsForm } from "../credentials-form";

export default function SignUpPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-6 py-16">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Create an account</h1>
        <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          This is a staging pilot. The data is fictional.
        </p>
      </header>
      <CredentialsForm mode="sign-up" />
    </main>
  );
}
