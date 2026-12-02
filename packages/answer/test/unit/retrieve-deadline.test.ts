import { describe, expect, it } from "vitest";
import { withDeadline } from "../../src/deadline";
import { RETRIEVE_MS } from "../../src/turn";

describe("retrieve deadline (T3-24)", () => {
  it("sets the retrieve budget to 1500 ms", () => {
    expect(RETRIEVE_MS).toBe(1500);
  });

  it("rejects with 'deadline' when a retrieve never settles, so the turn can abstain", async () => {
    const hung = new Promise<never>(() => undefined);
    await expect(withDeadline(20, undefined, () => hung)).rejects.toThrow("deadline");
  });

  it("returns the value when retrieve settles inside the budget", async () => {
    await expect(withDeadline(RETRIEVE_MS, undefined, async () => "pack")).resolves.toBe("pack");
  });
});
