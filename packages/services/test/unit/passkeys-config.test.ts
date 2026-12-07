import { describe, expect, it } from "vitest";
import { relyingPartyFromEnv } from "../../src/passkeys";

describe("passkey relying-party configuration fails closed (ADR 0012)", () => {
  it("accepts an https origin on the RP ID and a localhost origin for development", () => {
    expect(relyingPartyFromEnv({ WEBAUTHN_RP_ID: "posthumous-seven.vercel.app", WEBAUTHN_ORIGINS: "https://posthumous-seven.vercel.app" })).toEqual({
      rpId: "posthumous-seven.vercel.app",
      rpName: "Posthumous",
      origins: ["https://posthumous-seven.vercel.app"],
    });
    expect(relyingPartyFromEnv({ WEBAUTHN_RP_ID: "localhost", WEBAUTHN_ORIGINS: "http://localhost:3000" })?.origins).toEqual([
      "http://localhost:3000",
    ]);
  });

  it("returns null when either variable is missing", () => {
    expect(relyingPartyFromEnv({})).toBeNull();
    expect(relyingPartyFromEnv({ WEBAUTHN_RP_ID: "example.com" })).toBeNull();
    expect(relyingPartyFromEnv({ WEBAUTHN_ORIGINS: "https://example.com" })).toBeNull();
  });

  it("refuses an origin outside the RP ID, plain http, a path, or an RP ID with a scheme", () => {
    const base = { WEBAUTHN_RP_ID: "example.com" };
    expect(relyingPartyFromEnv({ ...base, WEBAUTHN_ORIGINS: "https://evil.test" })).toBeNull();
    expect(relyingPartyFromEnv({ ...base, WEBAUTHN_ORIGINS: "http://example.com" })).toBeNull();
    expect(relyingPartyFromEnv({ ...base, WEBAUTHN_ORIGINS: "https://example.com/app" })).toBeNull();
    expect(relyingPartyFromEnv({ WEBAUTHN_RP_ID: "https://example.com", WEBAUTHN_ORIGINS: "https://example.com" })).toBeNull();
    expect(relyingPartyFromEnv({ ...base, WEBAUTHN_ORIGINS: "not a url" })).toBeNull();
  });

  it("accepts a subdomain of the RP ID", () => {
    expect(relyingPartyFromEnv({ WEBAUTHN_RP_ID: "example.com", WEBAUTHN_ORIGINS: "https://app.example.com" })?.rpId).toBe("example.com");
  });
});
