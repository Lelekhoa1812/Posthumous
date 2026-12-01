import { describe, expect, it } from "vitest";
import { assertionKindFor, resolveDates } from "../../src/validate";

describe("assertion kind", () => {
  it("allows SUBJECT_DIRECT only for the subject's own words", () => {
    expect(assertionKindFor("SUBJECT", "SUBJECT")).toBe("SUBJECT_DIRECT");
    expect(assertionKindFor("SUBJECT", "CONTRIBUTOR")).toBe("THIRD_PARTY");
    expect(assertionKindFor("OTHER", "CONTRIBUTOR")).toBe("THIRD_PARTY");
    expect(assertionKindFor("UNCLEAR", "CONTRIBUTOR")).toBe("THIRD_PARTY");
    expect(assertionKindFor("OTHER", "SUBJECT")).toBe("DOCUMENTED");
    expect(assertionKindFor("UNCLEAR", "SUBJECT")).toBe("DOCUMENTED");
  });
});

describe("dates", () => {
  it("keeps precision consistent with the date string", () => {
    expect(resolveDates("2004", null, "YEAR")).toEqual({ from: "2004-01-01", to: "2004-12-31", precision: "YEAR" });
    expect(resolveDates("2004-08", null, "MONTH")).toMatchObject({ precision: "MONTH", from: "2004-08-01" });
    expect(resolveDates("2004-08-01", null, "DAY")).toEqual({ from: "2004-08-01", to: "2004-08-01", precision: "DAY" });
    expect(resolveDates(null, null, "UNKNOWN")).toEqual({ from: null, to: null, precision: "UNKNOWN" });
    expect(resolveDates("2004-02-31", null, "DAY")).toEqual({ error: "date_invalid" });
    expect(resolveDates("2004-08-01", "2004", "DAY")).toEqual({ error: "precision_mismatch" });
  });
});
