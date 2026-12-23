import { describe, expect, it } from "vitest";
import { resetPasswordStep, type ResetClient, type ResetStep } from "../../src/lib/auth/reset-password";

/** Named mock of the Neon Auth email-code client. */
function mockClient(error: { status?: number; code?: string } | null, calls: unknown[] = []): ResetClient {
  return {
    requestPasswordReset: async (args) => (calls.push(args), { error }),
    resetPassword: async (args) => (calls.push(args), { error }),
  };
}
const input = { email: "a@example.test", code: "123456", password: "long-enough-password" };
const codeStep: ResetStep = { name: "code", email: "a@example.test" };

describe("password reset by emailed code", () => {
  it("moves to the code step, without saying whether the account exists", async () => {
    expect(await resetPasswordStep(mockClient(null), { name: "email" }, input)).toEqual({ name: "code", email: input.email });
    expect(await resetPasswordStep(mockClient({ status: 400, code: "USER_NOT_FOUND" }), { name: "email" }, input)).toEqual({ name: "code", email: input.email });
  });

  it("stays on the email step when the request could not be made", async () => {
    for (const status of [429, 503]) {
      expect(await resetPasswordStep(mockClient({ status }), { name: "email" }, input)).toEqual({ name: "email", error: "failed" });
    }
  });

  it("sends the code and new password for the address the code went to", async () => {
    const calls: unknown[] = [];
    expect(await resetPasswordStep(mockClient(null, calls), codeStep, { ...input, email: "" })).toEqual({ name: "done" });
    expect(calls).toEqual([{ email: "a@example.test", otp: "123456", password: input.password }]);
  });

  it("tells a wrong code from a short password and from an outage", async () => {
    expect(await resetPasswordStep(mockClient({ status: 400, code: "INVALID_OTP" }), codeStep, input)).toMatchObject({ error: "code" });
    expect(await resetPasswordStep(mockClient({ status: 400, code: "PASSWORD_TOO_SHORT" }), codeStep, input)).toMatchObject({ error: "password" });
    expect(await resetPasswordStep(mockClient({ status: 502 }), codeStep, input)).toMatchObject({ error: "failed" });
  });

  // The real client rejects a refused request with the error itself; it does not return it.
  it("reads a rejected request the same way as a returned error", async () => {
    const rejecting = (error: unknown): ResetClient => ({
      requestPasswordReset: async () => Promise.reject(error),
      resetPassword: async () => Promise.reject(error),
    });
    expect(await resetPasswordStep(rejecting({ status: 400, code: "bad_request" }), codeStep, input)).toMatchObject({ error: "code" });
    expect(await resetPasswordStep(rejecting({ status: 422, code: "weak_password" }), codeStep, input)).toMatchObject({ error: "password" });
    expect(await resetPasswordStep(rejecting({ status: 429 }), codeStep, input)).toMatchObject({ error: "failed" });
    expect(await resetPasswordStep(rejecting(new TypeError("fetch failed")), codeStep, input)).toMatchObject({ error: "failed" });
    expect(await resetPasswordStep(rejecting(new TypeError("fetch failed")), { name: "email" }, input)).toEqual({ name: "email", error: "failed" });
  });
});
