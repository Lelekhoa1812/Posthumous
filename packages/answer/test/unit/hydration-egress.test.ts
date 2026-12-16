import { compileSqlText } from "@posthumous/db";
import { describe, expect, it } from "vitest";
import { HYDRATE_UNIT_COLS, objectsFrom, rowArray } from "../../src/retrieve/retrieve";

// Hydration runs once per question. row_to_json repeated every column name in every row (about half of 51 KB for 50 units).
describe("hydration sends rows as arrays", () => {
  it("builds a positional array, not an object with repeated keys", () => {
    const text = compileSqlText(rowArray("u", HYDRATE_UNIT_COLS));
    expect(text).toMatch(/^json_build_array\(u\.id, u\.unit_kind,/);
    expect(text).not.toMatch(/row_to_json|json_build_object/);
    expect(text.split(",")).toHaveLength(HYDRATE_UNIT_COLS.length);
  });

  it("rebuilds the same objects the old payload carried", () => {
    const rows = objectsFrom<{ id: string; text: string; authored_by_subject: boolean }>(HYDRATE_UNIT_COLS, [
      ["u1", "k", ["s1"], ["c1"], "xin chào", null, "vi", null, "2020-01-02", true],
    ]);
    expect(rows).toEqual([
      { id: "u1", unit_kind: "k", source_segment_ids: ["s1"], claim_ids: ["c1"], text: "xin chào", context_header: null, language: "vi", time_from: null, time_to: "2020-01-02", authored_by_subject: true },
    ]);
    expect(objectsFrom("id".split(","), null)).toEqual([]);
  });
});

describe("hydration asset metadata", () => {
  it("reads only the keys readMeta uses, not the whole metadata document", async () => {
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync(new URL("../../src/retrieve/retrieve.ts", import.meta.url), "utf8"),
    );
    const cte = source.slice(source.indexOf("asset_rows as ("), source.indexOf("claim_rows as ("));
    for (const key of ["title", "authorRelation", "sourceDatePrecision", "datePrecision"]) expect(cte).toContain(`'${key}'`);
    expect(cte).not.toMatch(/,\s*v\.metadata_json\s*\n/);
  });
});
