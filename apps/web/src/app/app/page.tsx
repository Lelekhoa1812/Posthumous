import { requireActor } from "@/lib/auth/server";
import { Suspense } from "react";
import { SignOutButton } from "./sign-out-button";

export const instant = false;

export default function AppHomePage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-6 py-16">
      <h1 className="text-2xl font-semibold">Your account</h1>
      <Suspense fallback={<p>Loading your account.</p>}>
        <AccountPanel />
      </Suspense>
    </main>
  );
}

async function AccountPanel() {
  const actor = await requireActor();
  return (
    <div className="flex flex-col gap-4">
      <p>
        Signed in as <span className="font-medium">{actor.email}</span>.
      </p>
      <SignOutButton />
    </div>
  );
}
