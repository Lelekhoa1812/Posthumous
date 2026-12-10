import { describe, expect, it } from "vitest";
import { storedChoice } from "@/lib/talk/stored-choice";

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, value),
  };
}

describe("storedChoice", () => {
  it("reads a saved value from the closed list and falls back on anything else", () => {
    expect(storedChoice("k", ["slow", "normal", "fast"], "normal", () => memoryStorage({ k: "slow" })).read()).toBe("slow");
    expect(storedChoice("k", ["slow", "normal", "fast"], "normal", () => memoryStorage({ k: "0.5" })).read()).toBe("normal");
    expect(storedChoice("k", ["slow", "normal", "fast"], "normal", () => memoryStorage()).read()).toBe("normal");
  });

  it("saves a choice and tells subscribers", () => {
    const storage = memoryStorage();
    const choice = storedChoice("k", ["normal", "large"], "normal", () => storage);
    let calls = 0;
    const stop = choice.subscribe(() => calls++);
    choice.set("large");
    expect(choice.read()).toBe("large");
    expect(storage.getItem("k")).toBe("large");
    expect(calls).toBe(1);
    stop();
    choice.set("normal");
    expect(calls).toBe(1);
  });

  it("keeps working for the page load when storage throws", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    const choice = storedChoice("k", ["normal", "large"], "normal", blocked);
    expect(choice.read()).toBe("normal");
    choice.set("large");
    expect(choice.read()).toBe("large");
  });
});
