import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURE_ROOT } from "../../src/corpus.js";

const TEXT = new Set([".md", ".txt", ".json", ".jsonl", ".eml", ".html"]);

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) walk(abs, out);
    else out.push(abs);
  }
}

function isReservedPhone(digits: string): boolean {
  return /^0491570\d{3}$/.test(digits) || /^55501\d{2}$/.test(digits);
}

describe("fixture privacy", () => {
  const files: string[] = [];
  walk(FIXTURE_ROOT, files);
  const texts = files.filter((file) => TEXT.has(file.slice(file.lastIndexOf("."))));

  it("uses only example.test and example.com email domains", () => {
    const email = /[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
    const bad: string[] = [];
    for (const file of texts) {
      const body = readFileSync(file, "utf8");
      for (const match of body.matchAll(email)) {
        const domain = match[1]?.toLowerCase();
        if (domain !== "example.test" && domain !== "example.com") {
          bad.push(`${relative(FIXTURE_ROOT, file)} ${match[0]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("uses only reserved fictional phone numbers", () => {
    const patterns = [/\+61[\s-]?\d[\d\s-]{6,}\d/g, /\b04\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g, /\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/g, /\(\d{3}\)\s*\d{3}[- ]\d{4}/g];
    const bad: string[] = [];
    for (const file of texts) {
      const body = readFileSync(file, "utf8");
      for (const pattern of patterns) {
        for (const match of body.matchAll(pattern)) {
          const digits = match[0].replace(/\D/g, "");
          if (!isReservedPhone(digits)) bad.push(`${relative(FIXTURE_ROOT, file)} ${match[0]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
