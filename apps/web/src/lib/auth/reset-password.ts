/**
 * The two steps of a password reset by emailed code. Neon Auth makes, emails and checks the code; nothing is stored
 * here. The first step never says whether an account exists for the address.
 */
export type ResetStep =
  | { name: "email"; error?: "failed" }
  | { name: "code"; email: string; error?: "code" | "password" | "failed" }
  | { name: "done"; error?: never };

type Reply = { error: { status?: number; code?: string } | null };

export type ResetClient = {
  requestPasswordReset(args: { email: string }): Promise<Reply>;
  resetPassword(args: { email: string; otp: string; password: string }): Promise<Reply>;
};

export async function resetPasswordStep(
  client: ResetClient,
  step: ResetStep,
  input: { email: string; code: string; password: string },
): Promise<ResetStep> {
  if (step.name === "done") return step;
  try {
    if (step.name === "email") {
      const { error } = await client.requestPasswordReset({ email: input.email });
      // "No such account" is answered like success; only a fault or a rate limit is shown.
      if (error && (!error.status || error.status === 429 || error.status >= 500)) return { name: "email", error: "failed" };
      return { name: "code", email: input.email };
    }
    const { error } = await client.resetPassword({ email: step.email, otp: input.code, password: input.password });
    if (!error) return { name: "done" };
    if (/password/i.test(error.code ?? "")) return { ...step, error: "password" };
    if (!error.status || error.status === 429 || error.status >= 500) return { ...step, error: "failed" };
    return { ...step, error: "code" };
  } catch {
    return step.name === "email" ? { name: "email", error: "failed" } : { ...step, error: "failed" };
  }
}
