import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURE_ROOT, loadManifest } from "../corpus";
import { validateEvalItem, type EvalItem } from "../eval-schema";
import type { SuiteName } from "./adapter";

export type LoadedSuite = {
  name: SuiteName;
  datasetId: string;
  version: string;
  items: EvalItem[];
};

export function loadSuite(name: SuiteName): LoadedSuite {
  if (name === "fictional") {
    const manifest = loadManifest();
    const items = [...readJsonl("eval/questions.en.jsonl"), ...readJsonl("eval/questions.vi.jsonl")];
    return { name, datasetId: manifest.datasetId, version: manifest.datasetVersion, items: checked(items) };
  }
  const manifest = JSON.parse(readFileSync(join(FIXTURE_ROOT, "public-record/borman/manifest.json"), "utf8")) as {
    datasetId?: string;
    version?: string;
  };
  if (typeof manifest.datasetId !== "string" || typeof manifest.version !== "string") {
    throw new Error("borman manifest is missing datasetId or version");
  }
  return {
    name,
    datasetId: manifest.datasetId,
    version: manifest.version,
    items: checked(readJsonl("public-record/borman/qas.jsonl")),
  };
}

function readJsonl(relativePath: string): EvalItem[] {
  const raw = readFileSync(join(FIXTURE_ROOT, relativePath), "utf8").trim();
  if (raw.length === 0) return [];
  return raw.split("\n").map((line) => JSON.parse(line) as EvalItem);
}

function checked(items: EvalItem[]): EvalItem[] {
  for (const item of items) {
    const errors = validateEvalItem(item);
    if (errors.length > 0) throw new Error(`${item.id}: ${errors.join(", ")}`);
  }
  return items;
}
