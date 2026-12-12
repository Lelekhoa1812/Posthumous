import { createNeonAuth } from "@neon/auth/next/server";
import { resolveAccount } from "@posthumous/db";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { cache } from "react";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const auth = createNeonAuth({
  baseUrl: requiredEnv("NEON_AUTH_BASE_URL"),
  cookies: {
    secret: requiredEnv("NEON_AUTH_COOKIE_SECRET"),
  },
});

export type Actor = {
  accountId: string;
  email: string;
  name: string;
};

/**
 * Verified session mapped to the app account.
 * Identity comes only from the Neon Auth session, then `resolveAccount`.
 * Cached for the current request.
 */
export const requireActor = cache(async (): Promise<Actor> => {
  await connection();

  // A failed check is retried once before sign-in, so one slow upstream call does not sign a family member out.
  let { data, error } = await auth.getSession();
  if (error) ({ data, error } = await auth.getSession());
  const user = data?.user;
  if (error || !user?.id) redirect("/auth/sign-in");

  const accountId = await resolveAccount({
    issuer: requiredEnv("NEON_AUTH_BASE_URL"),
    sub: user.id,
    email: user.email ?? null,
    name: user.name ?? null,
  });

  return {
    accountId,
    email: user.email ?? "",
    name: user.name ?? "",
  };
});
