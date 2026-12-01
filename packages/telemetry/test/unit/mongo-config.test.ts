import { afterEach, describe, expect, it } from "vitest";
import { mongoDbName } from "../../src/config";

const prior = { ...process.env };

afterEach(() => {
  process.env = { ...prior };
});

describe("mongoDbName", () => {
  it("defaults to posthumous_preview on preview scope", () => {
    delete process.env.MONGODB_DB;
    process.env.STORE_SCOPE = "preview";
    expect(mongoDbName()).toBe("posthumous_preview");
  });

  it("defaults to posthumous on production scope", () => {
    delete process.env.MONGODB_DB;
    process.env.STORE_SCOPE = "production";
    expect(mongoDbName()).toBe("posthumous");
  });
});