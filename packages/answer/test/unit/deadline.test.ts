import { describe, expect, it } from "vitest";
import { withDeadline } from "../../src/deadline";

describe("withDeadline", () => {
  it("returns a reply the callee hands back after the abort", async () => {
    const result = await withDeadline(30, undefined, (signal) => new Promise<string>((resolve) => signal.addEventListener("abort", () => resolve("held"))));
    expect(result).toBe("held");
  });
  it("rejects when the callee ignores the abort", async () => {
    await expect(withDeadline(20, undefined, () => new Promise<string>(() => {}))).rejects.toThrow("deadline");
  });
  it("passes a fast result through", async () => {
    expect(await withDeadline(100, undefined, async () => "ok")).toBe("ok");
  });
});
