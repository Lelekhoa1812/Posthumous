"use client";

import { authClient } from "@/lib/auth/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  return (
    <button
      type="button"
      disabled={pending}
      className="h-11 w-fit rounded-md border border-black/15 px-4 text-sm disabled:opacity-60"
      onClick={() => {
        setPending(true);
        void authClient
          .signOut()
          .catch(() => undefined)
          .finally(() => {
            router.push("/auth/sign-in");
            router.refresh();
          });
      }}
    >
      Sign out
    </button>
  );
}
