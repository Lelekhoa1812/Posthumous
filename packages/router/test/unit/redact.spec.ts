import { describe, expect, it } from "vitest";
import { redact, registerSecrets, scrubKeys } from "../../src/redact.js";
import { getProvider } from "../../src/catalog.js";
import { TEST_KEY } from "./helpers.js";
import { keyHint as kh } from "../../src/keys.js";

describe("spec §5.1", () => {
  it("spec-5.1-52: NimError redacts nvapi-like substrings", () => {
    expect(redact(`failed with ${TEST_KEY}`)).not.toContain("nvapi-");
    expect(redact(`failed with ${TEST_KEY}`)).toContain("[key]");
  });

  it("spec-5.1-49: repr has no key material", () => {
    const hint = kh(getProvider("nim"));
    expect(hint).not.toContain(TEST_KEY);
    expect(hint).toContain("NVIDIA_NIM");
  });
});

describe("spec §5.1 exhaustion", () => {
  it("spec-5.1-32: exhaustion redacts body", () => {
    registerSecrets([TEST_KEY]);
    const body = `error bearer ${TEST_KEY}`;
    expect(scrubKeys(body)).not.toContain(TEST_KEY.slice(0, 12));
  });
});