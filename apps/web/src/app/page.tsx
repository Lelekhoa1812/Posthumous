import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-6 py-16">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold">Posthumous</h1>
        <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          This is a staging pilot. The data is fictional.
        </p>
      </header>
      <nav className="flex gap-4 text-sm">
        <Link href="/auth/sign-in" className="underline">
          Sign in
        </Link>
        <Link href="/auth/sign-up" className="underline">
          Create an account
        </Link>
      </nav>
    </main>
  );
}
