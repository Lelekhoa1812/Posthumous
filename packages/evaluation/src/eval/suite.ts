import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURE_ROOT, loadManifest } from "../corpus";
import { validateEvalItem, validateHardFields, validateSessions, type EvalItem } from "../eval-schema";
import type { SuiteName } from "./adapter";

/** All suites accepted by the evaluation CLI (corpus suites plus offline conversation cassettes). */
export type CliSuiteName = SuiteName | "conversation";
export const CLI_SUITES: readonly CliSuiteName[] = ["fictional", "borman", "conversation"];

export function isConversationSuite(name: CliSuiteName): name is "conversation" {
  return name === "conversation";
}

/** base: the original questions. pressure: the hard sets (docs/quality/pressure-suite.md). all: both. */
export type SuiteSet = "base" | "pressure" | "all";
export const SUITE_SETS: readonly SuiteSet[] = ["base", "pressure", "all"];

export type LoadedSuite = {
  name: SuiteName;
  set: SuiteSet;
  datasetId: string;
  version: string;
  items: EvalItem[];
};

const BASE_FILES: Record<SuiteName, readonly string[]> = {
  fictional: ["eval/questions.en.jsonl", "eval/questions.vi.jsonl"],
  borman: ["public-record/borman/qas.jsonl"],
};

const HARD_FILES: Record<SuiteName, readonly string[]> = {
  fictional: ["eval/hard.en.jsonl", "eval/hard.vi.jsonl"],
  borman: ["public-record/borman/hard.jsonl"],
};

export function suiteFiles(name: SuiteName, set: SuiteSet): string[] {
  const base = set === "base" || set === "all" ? BASE_FILES[name] : [];
  const hard = set === "pressure" || set === "all" ? HARD_FILES[name] : [];
  return [...base, ...hard];
}

export function loadSuite(name: SuiteName, set: SuiteSet = "base"): LoadedSuite {
  const meta = suiteMeta(name);
  const items = suiteFiles(name, set).flatMap((file) => readJsonl(file));
  const checkedItems = checked(items);
  const sessionErrors = validateSessions(checkedItems);
  if (sessionErrors.length > 0) throw new Error(sessionErrors.join("; "));
  return { name, set, datasetId: meta.datasetId, version: meta.version, items: checkedItems };
}

function suiteMeta(name: SuiteName): { datasetId: string; version: string } {
  if (name === "fictional") {
    const manifest = loadManifest();
    return { datasetId: manifest.datasetId, version: manifest.datasetVersion };
  }
  const manifest = JSON.parse(readFileSync(join(FIXTURE_ROOT, "public-record/borman/manifest.json"), "utf8")) as {
    datasetId?: string;
    version?: string;
  };
  if (typeof manifest.datasetId !== "string" || typeof manifest.version !== "string") {
    throw new Error("borman manifest is missing datasetId or version");
  }
  return { datasetId: manifest.datasetId, version: manifest.version };
}

function readJsonl(relativePath: string): EvalItem[] {
  const raw = readFileSync(join(FIXTURE_ROOT, relativePath), "utf8").trim();
  if (raw.length === 0) return [];
  return raw.split("\n").map((line) => JSON.parse(line) as EvalItem);
}

function checked(items: EvalItem[]): EvalItem[] {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) throw new Error(`duplicate item id: ${item.id}`);
    seen.add(item.id);
    const errors = [...validateEvalItem(item), ...validateHardFields(item as unknown as Record<string, unknown>)];
    if (errors.length > 0) throw new Error(`${item.id}: ${[...new Set(errors)].join(", ")}`);
  }
  return items;
}
