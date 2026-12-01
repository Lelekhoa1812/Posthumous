import { describe, expect, it } from "vitest";
import { getProvider } from "../../src/catalog.js";
import { loadProviderKeys } from "../../src/keys.js";

describe("spec §5.1", () => {
  it("spec-5.1-47: load keys dedupes list and indexed vars", () => {
    const env = {
      NVIDIA_NIM_API_KEYS: "k1 k2",
      NVIDIA_NIM_API_KEY_1: "k1",
      NVIDIA_NIM_API_KEY_2: "k3",
    };
    expect(loadProviderKeys(getProvider("nim"), env)).toEqual(["k1", "k2", "k3"]);
  });
});

describe("spec §5.2", () => {
  it("spec-5.2-1: Gemini key aliases", () => {
    const env = { GEMINI_API_KEY_1: "a", GEMINI_API_KEY_2: "b", GOOGLE_API_KEY_1: "a" };
    expect(loadProviderKeys(getProvider("gemini"), env)).toEqual(["a", "b"]);
  });

  it("spec-5.2-28: OpenRouter indexed keys", () => {
    const env = { OPEN_ROUTER_API_KEY_1: "or1", OPEN_ROUTER_API_KEY_2: "or2" };
    expect(loadProviderKeys(getProvider("openrouter"), env)).toEqual(["or1", "or2"]);
  });
});