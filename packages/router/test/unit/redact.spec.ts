import { describe, expect, it } from "vitest";
import { redact, registerSecrets, scrubKeys } from "../../src/redact";
import { getProvider } from "../../src/catalog";
import { TEST_KEY } from "./helpers";
import { keyHint as kh } from "../../src/keys";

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

describe("speech vendor keys", () => {
  it("scrubs ElevenLabs sk_ keys and Fish sk- keys", () => {
    const eleven = `sk_${"ab12".repeat(12)}`;
    const fish = `sk-fake-${"x1".repeat(20)}`;
    const out = scrubKeys(`a ${eleven} b ${fish}`);
    expect(out).not.toContain(eleven);
    expect(out).not.toContain(fish);
  });

  it("addSecrets keeps earlier registrations and enforces a bounded cap", async () => {
    const { addSecrets } = await import("../../src/redact");
    registerSecrets(["first-secret-literal"]);
    addSecrets(["second-secret-literal"]);
    const out = scrubKeys("first-secret-literal second-secret-literal");
    expect(out).toBe("[key] [key]");

    // Adding >256 secrets evicts oldest while keeping the most recent 256.
    const batch = Array.from({ length: 300 }, (_, i) => `bounded-secret-item-${String(i).padStart(4, "0")}`);
    addSecrets(batch);
    expect(scrubKeys(batch[299]!)).toBe("[key]");
    expect(scrubKeys(batch[44]!)).toBe("[key]");
    expect(scrubKeys(batch[0]!)).toBe(batch[0]);
  });
});

describe("spec §5.1 exhaustion", () => {
  it("spec-5.1-32: exhaustion redacts body", () => {
    registerSecrets([TEST_KEY]);
    const body = `error bearer ${TEST_KEY}`;
    expect(scrubKeys(body)).not.toContain(TEST_KEY.slice(0, 12));
  });
});