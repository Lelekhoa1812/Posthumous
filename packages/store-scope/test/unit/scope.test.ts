import { describe, expect, it } from "vitest";
import {
  assertRuntimeStoreScope,
  assertStorageWriteKey,
  mongoDbName,
  readStoreScope,
  redisKeyNamespace,
  withStorageScopePrefix,
} from "../../src/index";

describe("readStoreScope", () => {
  it("prefers STORE_SCOPE over VERCEL_ENV", () => {
    expect(readStoreScope({ STORE_SCOPE: "production", VERCEL_ENV: "preview" })).toBe("production");
  });

  it("infers from VERCEL_ENV when STORE_SCOPE is unset", () => {
    expect(readStoreScope({ VERCEL_ENV: "preview" })).toBe("preview");
    expect(readStoreScope({ VERCEL_ENV: "production" })).toBe("production");
  });

  it("defaults to preview off Vercel and in vercel dev", () => {
    expect(readStoreScope({})).toBe("preview");
    expect(readStoreScope({ VERCEL_ENV: "development" })).toBe("preview");
  });
});

describe("assertRuntimeStoreScope", () => {
  it("rejects preview deployment with production scope", () => {
    expect(() => assertRuntimeStoreScope({ VERCEL_ENV: "preview", STORE_SCOPE: "production" })).toThrow(
      /STORE_SCOPE must be preview/,
    );
  });

  it("allows matching preview scope", () => {
    expect(() => assertRuntimeStoreScope({ VERCEL_ENV: "preview", STORE_SCOPE: "preview" })).not.toThrow();
  });
});

describe("mongoDbName", () => {
  it("uses preview default and blocks production name on preview", () => {
    expect(mongoDbName({ STORE_SCOPE: "preview" })).toBe("posthumous_preview");
    expect(() => mongoDbName({ STORE_SCOPE: "preview", MONGODB_DB: "posthumous" })).toThrow(/preview must not/);
  });

  it("blocks preview db name on production", () => {
    expect(() => mongoDbName({ STORE_SCOPE: "production", MONGODB_DB: "posthumous_preview" })).toThrow(
      /production must not/,
    );
  });
});

describe("redisKeyNamespace", () => {
  it("tracks store scope", () => {
    expect(redisKeyNamespace({ STORE_SCOPE: "preview" })).toBe("preview");
    expect(redisKeyNamespace({ STORE_SCOPE: "production" })).toBe("production");
  });
});

describe("storage keys", () => {
  it("prefixes non-test keys on preview", () => {
    expect(withStorageScopePrefix("quarantine/a/b", { STORE_SCOPE: "preview" })).toBe("test/quarantine/a/b");
    expect(withStorageScopePrefix("test/run/x", { STORE_SCOPE: "preview" })).toBe("test/run/x");
  });

  it("leaves production keys unchanged", () => {
    expect(withStorageScopePrefix("ws/x/y", { STORE_SCOPE: "production" })).toBe("ws/x/y");
  });

  it("enforces write boundaries", () => {
    expect(() => assertStorageWriteKey("ws/x", { STORE_SCOPE: "preview" })).toThrow(/preview storage writes/);
    expect(() => assertStorageWriteKey("test/x", { STORE_SCOPE: "production" })).toThrow(/production storage must not/);
    expect(() => assertStorageWriteKey("test/x", { STORE_SCOPE: "preview" })).not.toThrow();
  });
});