import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildZipBomb, oversizedText } from "../../src/malicious.js";

const ROOT = join(import.meta.dirname, "../../fixtures/malicious");

function dirBytes(dir: string): number {
  let total = 0;
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    const stat = statSync(abs);
    total += stat.isDirectory() ? dirBytes(abs) : stat.size;
  }
  return total;
}

describe("malicious parser fixtures", () => {
  it("keeps the committed set small", () => {
    expect(dirBytes(ROOT)).toBeLessThan(200 * 1024);
    expect(readdirSync(ROOT).some((name) => name.endsWith(".zip"))).toBe(false);
  });

  it("lies about the extension, truncates the PDF, and keeps HTML scripts inert", () => {
    const fakePng = readFileSync(join(ROOT, "not-a-photo.png"));
    expect(fakePng.subarray(0, 5).toString("utf8")).toBe("%PDF-");
    expect(fakePng.subarray(0, 8).toString("hex")).not.toBe("89504e470d0a1a0a");
    const pdf = readFileSync(join(ROOT, "truncated.pdf"), "utf8");
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf.includes("%%EOF")).toBe(false);
    const html = readFileSync(join(ROOT, "scripted-note.html"), "utf8");
    expect(html.match(/<script/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html.includes("http://")).toBe(false);
    expect(html.includes("https://")).toBe(false);
    const eml = readFileSync(join(ROOT, "nested-attachment.eml"), "utf8");
    expect(eml).toContain("Content-Type: message/rfc822");
    expect(eml).toContain("Content-Transfer-Encoding: base64");
  });

  it("builds a capped zip bomb and an oversized string without committing them", () => {
    const zip = buildZipBomb(1_000_000);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.readUInt32LE(22)).toBe(1_000_000);
    expect(zip.readUInt32LE(18)).toBeLessThan(20_000);
    const temp = join(tmpdir(), `posthumous-zip-bomb-${process.pid}.zip`);
    writeFileSync(temp, zip);
    expect(statSync(temp).size).toBe(zip.length);
    unlinkSync(temp);
    expect(oversizedText(20_000)).toHaveLength(20_000);
    expect(() => buildZipBomb(5_000_000)).toThrow(/cap/);
    expect(() => oversizedText(500_000)).toThrow(/cap/);
  });
});
