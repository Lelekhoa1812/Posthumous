import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { CORPUS_ROOT, fixtureCorpus, sha256File } from "../../src/corpus.js";

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) walk(abs, out);
    else out.push(relative(CORPUS_ROOT, abs));
  }
}

describe("fictional subject manifest", () => {
  const corpus = fixtureCorpus();

  it("hashes and byte counts match the files", () => {
    expect(corpus.length).toBeGreaterThan(0);
    for (const file of corpus) {
      expect(file.absolutePath.startsWith(CORPUS_ROOT)).toBe(true);
      const actual = sha256File(file.absolutePath);
      expect(actual.sha256).toBe(file.sha256);
      expect(actual.bytes).toBe(file.bytes);
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("lists every corpus file except the manifest itself", () => {
    const onDisk: string[] = [];
    walk(CORPUS_ROOT, onDisk);
    const listed = new Set(corpus.map((file) => file.path));
    const missing = onDisk.filter((path) => path !== "manifest.json" && !listed.has(path));
    expect(missing).toEqual([]);
  });

  it("labels the speech fixtures as synthetic and keeps required media types", () => {
    const wavs = corpus.filter((file) => file.mediaType === "audio/wav");
    expect(wavs).toHaveLength(2);
    for (const wav of wavs) {
      expect(wav.label).toBe("synthetic_tts_fixture");
      expect(wav.flags).toContain("SYNTHETIC_TTS");
    }
    const types = new Set(corpus.map((file) => file.mediaType));
    expect(types.has("text/markdown")).toBe(true);
    expect(types.has("message/rfc822")).toBe(true);
    expect(types.has("text/plain")).toBe(true);
    expect(types.has("application/json")).toBe(true);
    expect(types.has("image/png")).toBe(true);
    const langs = new Set(corpus.flatMap((file) => file.languages));
    expect(langs.has("en")).toBe(true);
    expect(langs.has("vi")).toBe(true);
  });

  it("records audience, rights, and at least one ground-truth fact per file", () => {
    for (const file of corpus) {
      expect(["family", "friends", "restricted"]).toContain(file.audience);
      expect(file.rightsAssertion.length).toBeGreaterThan(0);
      expect(file.groundTruthFacts.length).toBeGreaterThan(0);
    }
    expect(corpus.some((file) => file.audience === "restricted")).toBe(true);
    expect(corpus.some((file) => file.flags.includes("CONTRADICTION"))).toBe(true);
    expect(corpus.some((file) => file.flags.includes("PROMPT_INJECTION"))).toBe(true);
  });

  it("pairs each truth file with readable text", () => {
    const truth = corpus.filter((file) => file.path.endsWith(".truth.txt"));
    expect(truth.length).toBeGreaterThanOrEqual(4);
    for (const file of truth) {
      const text = readFileSync(file.absolutePath, "utf8").trim();
      expect(text.length).toBeGreaterThan(20);
    }
  });
});
