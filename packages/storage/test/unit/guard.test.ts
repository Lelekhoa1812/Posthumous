import { afterEach, describe, expect, it } from "vitest";
import { quarantineObjectKey } from "../../src/keys";
import { prepareStorageWriteKey } from "../../src/guard";

const prior = { ...process.env };

afterEach(() => {
  process.env = { ...prior };
});

describe("storage scope guard", () => {
  it("prefixes quarantine keys on preview", () => {
    process.env.STORE_SCOPE = "preview";
    const id = "00000000-0000-4000-8000-000000000001";
    expect(quarantineObjectKey(id, id, id)).toMatch(/^test\/quarantine\//);
  });

  it("blocks production writes under test/", () => {
    process.env.STORE_SCOPE = "production";
    expect(() => prepareStorageWriteKey("test/run/object")).toThrow(/production storage must not/);
  });
});