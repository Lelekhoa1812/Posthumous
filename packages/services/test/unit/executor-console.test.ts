import { describe, expect, it } from "vitest";
import type { MembershipRole } from "@posthumous/contracts";
import { defaultFeatureFlags } from "@posthumous/contracts";
import { grantStatus, lifecycleControls, toGrantView } from "../../src/executor-console";

const NOW = new Date("2026-12-29T00:00:00.000Z");

describe("grantStatus", () => {
  it("is ACTIVE with no expiry and no revocation", () => {
    expect(grantStatus({ validFrom: "2026-01-01T00:00:00.000Z", expiresAt: null, revokedAt: null }, NOW)).toBe("ACTIVE");
  });

  it("is REVOKED when revoked, even if the expiry is still in the future", () => {
    expect(
      grantStatus(
        { validFrom: "2026-01-01T00:00:00.000Z", expiresAt: "2027-01-01T00:00:00.000Z", revokedAt: "2026-12-01T00:00:00.000Z" },
        NOW,
      ),
    ).toBe("REVOKED");
  });

  it("is EXPIRED once the expiry has passed", () => {
    expect(grantStatus({ validFrom: "2026-01-01T00:00:00.000Z", expiresAt: "2026-12-01T00:00:00.000Z", revokedAt: null }, NOW)).toBe("EXPIRED");
  });

  it("is PENDING before valid_from", () => {
    expect(grantStatus({ validFrom: "2027-01-01T00:00:00.000Z", expiresAt: null, revokedAt: null }, NOW)).toBe("PENDING");
  });
});

describe("toGrantView", () => {
  it("never includes the grantee account id, so stewards see what is shared, not with whom by id", () => {
    const view = toGrantView(
      {
        action: "memorial_text",
        granteeAccountId: "00000000-0000-4000-8000-0000000001b1",
        audienceId: null,
        validFrom: "2026-01-01T00:00:00.000Z",
        expiresAt: null,
        revokedAt: null,
      },
      NOW,
    );
    expect(Object.keys(view).sort()).toEqual(["action", "audienceId", "expiresAt", "status", "validFrom"]);
    expect(view.status).toBe("ACTIVE");
    expect(view.action).toBe("memorial_text");
  });
});

describe("lifecycleControls", () => {
  const controls = (roles: MembershipRole[], state: "ACTIVE_MEMORIAL" | "FROZEN", mfa = false) =>
    lifecycleControls(
      { accountId: "a", kind: "human", roles, adultAttested: true, mfa },
      { workspaceId: "w", subjectId: "s" },
      { now: NOW.toISOString(), subjectState: state, consent: {}, grants: [], audienceIds: [], flags: defaultFeatureFlags },
    );

  it("offers freeze to the subject only, never to an owner or executor", () => {
    expect(controls(["SUBJECT"], "ACTIVE_MEMORIAL")).toEqual({ canFreeze: true, canRestore: false });
    expect(controls(["OWNER"], "ACTIVE_MEMORIAL")).toEqual({ canFreeze: false, canRestore: false });
    expect(controls(["EXECUTOR"], "ACTIVE_MEMORIAL")).toEqual({ canFreeze: false, canRestore: false });
  });

  it("offers restore only to a trust operator with MFA", () => {
    expect(controls(["SUBJECT"], "FROZEN").canRestore).toBe(false);
    expect(controls(["OWNER", "EXECUTOR"], "FROZEN").canRestore).toBe(false);
    expect(controls(["OWNER", "TRUST_OPERATOR"], "FROZEN", false).canRestore).toBe(false);
    expect(controls(["OWNER", "TRUST_OPERATOR"], "FROZEN", true)).toEqual({ canFreeze: false, canRestore: true });
  });
});
