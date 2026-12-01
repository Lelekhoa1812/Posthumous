import { describe, expect, it } from "vitest";
import { canonicalJson, hashRequest } from "../../src/hash.js";

describe("hashRequest", () => {
  it("is stable across key order", () => {
    const a = { subjectId: "00000000-0000-4000-8000-000000000001", action: "ARCHIVE_VIEW" };
    const b = { action: "ARCHIVE_VIEW", subjectId: "00000000-0000-4000-8000-000000000001" };
    expect(hashRequest(a)).toBe(hashRequest(b));
  });

  it("canonicalJson sorts nested keys", () => {
    expect(canonicalJson({ z: 1, a: { y: 2, b: 3 } })).toBe('{"a":{"b":3,"y":2},"z":1}');
  });
});