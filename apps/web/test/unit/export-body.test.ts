import { describe, expect, it } from "vitest";
import { parseExportScopeBody } from "@/lib/export-body";

describe("parseExportScopeBody", () => {
  it("uses the default scope for an empty body", () => {
    expect(parseExportScopeBody("")).toEqual({ includeOriginals: true, includeVoiceRecords: true });
    expect(parseExportScopeBody("   ")).toEqual({ includeOriginals: true, includeVoiceRecords: true });
  });

  it("reads a narrower scope", () => {
    expect(parseExportScopeBody(JSON.stringify({ scope: { includeVoiceRecords: false } }))).toEqual({
      includeOriginals: true,
      includeVoiceRecords: false,
    });
  });

  it("refuses non-JSON, arrays, and any key other than scope", () => {
    expect(() => parseExportScopeBody("{not json")).toThrow();
    expect(() => parseExportScopeBody("[]")).toThrow();
    expect(() => parseExportScopeBody(JSON.stringify({ storageKey: "ws/x" }))).toThrow();
    expect(() => parseExportScopeBody(JSON.stringify({ scope: {}, bucket: "b" }))).toThrow();
  });

  it("refuses unknown fields inside the scope", () => {
    expect(() => parseExportScopeBody(JSON.stringify({ scope: { providerKey: "k" } }))).toThrow();
  });
});
