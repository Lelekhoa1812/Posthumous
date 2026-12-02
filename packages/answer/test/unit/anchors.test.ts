import { describe, expect, it } from "vitest";
import type { Tx } from "@posthumous/db";
import { pickAnchor, relativeRequest, resolveAnchorDate, unitOverlaps, windowForAnchor } from "../../src/anchors";
import { extractQuery } from "../../src/query";

const arrival = {
  statement: "I arrived in Melbourne on 14 February 1979.",
  validFrom: "1979-02-14",
  assertionKind: "SUBJECT_DIRECT",
  polarity: "POSITIVE",
};

describe("relative time", () => {
  it("sets the next calendar year after the arrival claim", () => {
    expect(relativeRequest("What did she write in the year after she arrived in Melbourne?")).toEqual({ kind: "year_after" });
    expect(relativeRequest("What did Mai Linh do in the calendar year after she arrived?")).toEqual({ kind: "year_after" });
    const picked = pickAnchor("What did she write in the year after she arrived in Melbourne?", [arrival]);
    expect(picked?.iso).toBe("1979-02-14");
    expect(windowForAnchor("1979-02-14", "year_after")).toEqual({ from: "1980-01-01", to: "1980-12-31" });
  });

  it("keeps today's bounds when no anchor phrase is present", () => {
    expect(relativeRequest("In 2006, what did she write?")).toBeNull();
    expect(pickAnchor("In 2006, what did she write?", [arrival])).toBeNull();
    const year = extractQuery("In 2006, what did she write?");
    expect(year.timeFrom).toBe("2006-01-01");
    expect(year.timeTo).toBe("2006-12-31");
  });

  it("sets both ends for after, before, and a year of age", () => {
    expect(windowForAnchor("1979-02-14", "after")).toEqual({ from: "1979-02-15", to: "1980-12-31" });
    expect(windowForAnchor("1979-02-14", "before")).toEqual({ from: "1978-01-01", to: "1979-02-13" });
    const birth = pickAnchor("What was she doing when she was 20?", [
      { statement: "I was born on 12 March 1948 in Huế.", validFrom: null, assertionKind: "SUBJECT_DIRECT", polarity: "POSITIVE" },
    ]);
    expect(birth).toMatchObject({ iso: "1948-03-12", kind: "age", age: 20 });
    expect(windowForAnchor("1948-03-12", "age", 20)).toEqual({ from: "1968-03-12", to: "1969-03-11" });
  });

  it("ignores a negated claim and a unit that misses the window", () => {
    const picked = pickAnchor("What did she write in the year after she arrived in Melbourne?", [
      { statement: "I did not arrive in Melbourne in 1980.", validFrom: "1980-01-01", assertionKind: "SUBJECT_DIRECT", polarity: "NEGATIVE" },
      arrival,
    ]);
    expect(picked?.iso).toBe("1979-02-14");
    expect(unitOverlaps({ timeFrom: "1979-02-18", timeTo: "1979-02-18" }, { from: "1980-01-01", to: "1980-12-31" })).toBe(false);
    expect(unitOverlaps({ timeFrom: "1980-03-01", timeTo: "1980-03-01" }, { from: "1980-01-01", to: "1980-12-31" })).toBe(true);
    expect(unitOverlaps({ timeFrom: null, timeTo: null }, { from: "1980-01-01", to: "1980-12-31" })).toBe(false);
  });

  it("reads approved claims through the caller transaction", async () => {
    const seen: string[] = [];
    const tx = {
      selectFrom(table: string) {
        seen.push(table);
        return {
          select() {
            return this;
          },
          where() {
            return this;
          },
          async execute() {
            return [
              {
                statement: arrival.statement,
                valid_from: new Date("1979-02-14T00:00:00.000Z"),
                assertion_kind: "SUBJECT_DIRECT",
                polarity: "POSITIVE",
              },
            ];
          },
        };
      },
    } as unknown as Tx;
    const window = await resolveAnchorDate(tx, "subject", "What did she write in the year after she arrived in Melbourne?");
    expect(seen).toEqual(["claims"]);
    expect(window).toEqual({ from: "1980-01-01", to: "1980-12-31" });
    expect(await resolveAnchorDate(tx, "subject", "In 2006, what did she write?")).toBeNull();
  });
});
