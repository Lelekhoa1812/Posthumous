import { setStepUpSender, type StepUpSender } from "@posthumous/services";
import { auth } from "./auth/server";

/**
 * The email-OTP endpoints are mounted on the @neon/auth 0.8.2 server proxy at runtime (`emailOtp.sendVerificationOtp`,
 * `emailOtp.checkVerificationOtp`), but its published types leave them out. This is the narrow surface we use.
 */
type NeonEmailOtp = {
  sendVerificationOtp(args: { email: string; type: "sign-in" }): Promise<{ error: { status?: number } | null }>;
  checkVerificationOtp(args: { email: string; type: "sign-in"; otp: string }): Promise<{ error: { status?: number } | null }>;
};

const emailOtp = (auth as unknown as { emailOtp: NeonEmailOtp }).emailOtp;

/**
 * Production step-up adapter. Neon Auth generates the six-digit code, emails it to the signed-in account's address
 * and checks it. The code never passes through this app's logs or database. Upstream failures throw, so they are
 * not counted as wrong codes.
 */
const neonEmailCode: StepUpSender = {
  async sendCode(email) {
    const { error } = await emailOtp.sendVerificationOtp({ email, type: "sign-in" });
    if (error) throw new Error("step-up code could not be sent");
  },
  async checkCode(email, code) {
    const { error } = await emailOtp.checkVerificationOtp({ email, type: "sign-in", otp: code });
    if (!error) return true;
    if (!error.status || error.status >= 500) throw new Error("step-up code check unavailable");
    return false;
  },
};

setStepUpSender(neonEmailCode);
