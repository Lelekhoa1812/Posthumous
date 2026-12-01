import { describe, expect, it } from "vitest";
import { mapPgError } from "../../src/pg-errors.js";

describe("mapPgError", () => {
  it("maps insufficient privilege", () => {
    const err = Object.assign(new Error("rls"), { code: "42501" });
    expect(mapPgError(err).code).toBe("forbidden");
  });

  it("maps check violations to conflict when policy text matches", () => {
    const err = Object.assign(new Error("quorum not met"), { code: "23514" });
    expect(mapPgError(err).code).toBe("conflict");
  });

  it("maps invalid_parameter_value", () => {
    const err = Object.assign(new Error("bad"), { code: "22023" });
    expect(mapPgError(err).code).toBe("invalid");
  });
});