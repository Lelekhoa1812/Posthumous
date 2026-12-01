import { describe, expect, it } from "vitest";
import { stripSchema, unimplementedKeys, validate, jsonSlice } from "../../src/schema.js";

describe("spec §5.1 schema", () => {
  it("spec-5.1-34: local schema uses original minItems", () => {
    const schema = { type: "object", properties: { items: { type: "array", minItems: 2 } }, required: ["items"] };
    expect(validate({ items: [1] }, schema)).toMatch(/fewer than|minItems|required/i);
  });

  it("spec-5.1-35: property title kept; keyword title stripped", () => {
    const schema = { type: "object", title: "Root", properties: { title: { type: "string" } } };
    const stripped = stripSchema(schema) as Record<string, unknown>;
    expect(stripped.title).toBeUndefined();
    expect((stripped.properties as Record<string, unknown>).title).toBeDefined();
  });

  it("spec-5.1-25: unimplemented keys parsed", () => {
    expect([...unimplementedKeys('Unimplemented keys: ["minItems"]')]).toEqual(["minItems"]);
  });

  it("spec-5.1-58: JSON embedded in prose extracted", () => {
    const text = 'Here you go {"a":1} thanks';
    expect(jsonSlice(text)).toBe('{"a":1}');
  });
});