import { describe, expect, it } from "vitest";
import { canonicalJson, hashJson, NotJsonError } from "../../src/canonical";

describe("canonical JSON (runtime port test 30, 31)", () => {
  it("is stable across key order", () => {
    expect(hashJson({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: "x" } })).toBe(hashJson({ a: { c: "x", d: [1, { x: 1, y: 2 }] }, b: 1 }));
  });
  it("refuses values JSON would coerce or drop", () => {
    expect(() => canonicalJson({ at: new Date() })).toThrow(NotJsonError);
    expect(() => canonicalJson({ n: Number.NaN })).toThrow(NotJsonError);
    expect(() => canonicalJson({ u: undefined })).toThrow(NotJsonError);
    expect(() => canonicalJson({ f: () => 1 })).toThrow(NotJsonError);
    expect(() => canonicalJson(new Map())).toThrow(NotJsonError);
    expect(() => canonicalJson({ big: 1n })).toThrow(NotJsonError);
  });
  it("accepts plain nested JSON", () => {
    expect(canonicalJson({ z: null, a: [true, "s", 1.5] })).toBe('{"a":[true,"s",1.5],"z":null}');
  });
});
