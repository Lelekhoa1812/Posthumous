import { describe, expect, it } from "vitest";
import { foldConsent, type ConsentEventInput } from "../../src/index.js";

function event(patch: Partial<ConsentEventInput> & Pick<ConsentEventInput, "id" | "decision">): ConsentEventInput {
  return {
    purpose: "archive",
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...patch,
  };
}

const grant: ConsentEventInput[] = [
  event({ id: "a", decision: "PENDING", createdAt: "2026-01-01T00:00:00.000Z" }),
  event({ id: "b", decision: "VERIFIED", createdAt: "2026-01-02T00:00:00.000Z" }),
  event({ id: "c", decision: "ACTIVE", createdAt: "2026-01-03T00:00:00.000Z", expiresAt: "2026-06-01T00:00:00.000Z" }),
];

describe("consent fold", () => {
  it("grants through pending, verified, and active", () => {
    const folded = foldConsent(grant);
    expect(folded.rejected).toEqual([]);
    expect(folded.states).toEqual([
      { purpose: "archive", version: 1, state: "ACTIVE", eventId: "c", expiresAt: "2026-06-01T00:00:00.000Z" },
    ]);
  });

  it("is deterministic when the input order changes", () => {
    const shuffled = [grant[2]!, grant[0]!, grant[1]!];
    expect(foldConsent(shuffled)).toEqual(foldConsent(grant));
  });

  it("withdraws an active consent", () => {
    const folded = foldConsent([
      ...grant,
      event({ id: "d", decision: "REVOKED", createdAt: "2026-02-01T00:00:00.000Z" }),
    ]);
    expect(folded.states[0]?.state).toBe("REVOKED");
    expect(folded.rejected).toEqual([]);
  });

  it("expires from an event", () => {
    const folded = foldConsent([
      ...grant,
      event({ id: "d", decision: "EXPIRED", createdAt: "2026-06-01T00:00:00.000Z" }),
    ]);
    expect(folded.states[0]?.state).toBe("EXPIRED");
  });

  it("materialises expiry from expiresAt when now is past it", () => {
    const folded = foldConsent(grant, "2026-07-01T00:00:00.000Z");
    expect(folded.states[0]?.state).toBe("EXPIRED");
    expect(folded.states[0]?.eventId).toBe("c");
  });

  it("keeps active consent before the expiry instant", () => {
    expect(foldConsent(grant, "2026-05-01T00:00:00.000Z").states[0]?.state).toBe("ACTIVE");
  });

  it("rejects a skip from pending to active", () => {
    const folded = foldConsent([
      event({ id: "a", decision: "PENDING" }),
      event({ id: "b", decision: "ACTIVE", createdAt: "2026-01-02T00:00:00.000Z" }),
    ]);
    expect(folded.states[0]?.state).toBe("PENDING");
    expect(folded.rejected).toEqual([{ eventId: "b", reason: "illegal_transition" }]);
  });

  it("treats rejected as terminal for that version", () => {
    const folded = foldConsent([
      event({ id: "a", decision: "REJECTED" }),
      event({ id: "b", decision: "VERIFIED", createdAt: "2026-01-02T00:00:00.000Z" }),
    ]);
    expect(folded.states[0]?.state).toBe("REJECTED");
    expect(folded.rejected[0]?.reason).toBe("illegal_transition");
  });

  it("starts a new version only after the previous one is terminal", () => {
    const blocked = foldConsent([
      ...grant,
      event({ id: "d", decision: "PENDING", version: 2, createdAt: "2026-03-01T00:00:00.000Z" }),
    ]);
    expect(blocked.states[0]?.version).toBe(1);
    expect(blocked.rejected).toEqual([{ eventId: "d", reason: "version_not_terminal" }]);

    const opened = foldConsent([
      ...grant,
      event({ id: "d", decision: "REVOKED", createdAt: "2026-02-01T00:00:00.000Z" }),
      event({ id: "e", decision: "PENDING", version: 2, createdAt: "2026-03-01T00:00:00.000Z" }),
      event({ id: "f", decision: "VERIFIED", version: 2, createdAt: "2026-03-02T00:00:00.000Z" }),
      event({ id: "g", decision: "ACTIVE", version: 2, createdAt: "2026-03-03T00:00:00.000Z" }),
    ]);
    expect(opened.rejected).toEqual([]);
    expect(opened.states[0]).toMatchObject({ version: 2, state: "ACTIVE", eventId: "g" });
  });

  it("keeps purposes independent", () => {
    const folded = foldConsent([
      event({ id: "a", decision: "PENDING", purpose: "archive" }),
      event({ id: "b", decision: "PENDING", purpose: "export" }),
      event({ id: "c", decision: "VERIFIED", purpose: "export", createdAt: "2026-01-02T00:00:00.000Z" }),
    ]);
    expect(folded.states.map((row) => [row.purpose, row.state])).toEqual([
      ["archive", "PENDING"],
      ["export", "VERIFIED"],
    ]);
  });

  it("rejects a duplicate decision in the same version", () => {
    const folded = foldConsent([
      event({ id: "a", decision: "PENDING", createdAt: "2026-01-01T00:00:00.000Z" }),
      event({ id: "b", decision: "PENDING", createdAt: "2026-01-02T00:00:00.000Z" }),
    ]);
    expect(folded.rejected).toEqual([{ eventId: "b", reason: "duplicate_decision" }]);
  });

  it("breaks ties on id when timestamps match", () => {
    const same = "2026-01-01T00:00:00.000Z";
    const folded = foldConsent([
      event({ id: "b", decision: "VERIFIED", createdAt: same }),
      event({ id: "a", decision: "PENDING", createdAt: same }),
    ]);
    expect(folded.rejected).toEqual([]);
    expect(folded.states[0]?.state).toBe("VERIFIED");
  });
});
