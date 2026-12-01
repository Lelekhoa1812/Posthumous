import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type DatePrecision = "DAY" | "MONTH" | "YEAR" | "APPROXIMATE" | "UNKNOWN";
export type CorpusAudience = "family" | "friends" | "restricted";
export type CorpusAttribution = "SUBJECT_DIRECT" | "THIRD_PARTY" | "DOCUMENTED" | "MIXED";

export type GroundTruthFact = {
  id: string;
  statement: string;
};

export type ManifestFile = {
  path: string;
  sha256: string;
  bytes: number;
  mediaType: string;
  languages: string[];
  sourceDate: string | null;
  sourceDatePrecision: DatePrecision;
  rightsAssertion: string;
  audience: CorpusAudience;
  attribution: CorpusAttribution;
  label: string | null;
  flags: string[];
  groundTruthFacts: GroundTruthFact[];
};

export type CorpusManifest = {
  datasetId: string;
  datasetVersion: string;
  fictional: true;
  disclaimer: string;
  subject: {
    displayName: string;
    aliases: string[];
    birthDate: string;
    birthPrecision: DatePrecision;
    locale: "vi";
  };
  files: ManifestFile[];
};

export type CorpusEntry = ManifestFile & { absolutePath: string };

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FIXTURE_ROOT = join(PACKAGE_ROOT, "fixtures");
export const CORPUS_ROOT = join(FIXTURE_ROOT, "fictional-subject");
export const MANIFEST_PATH = join(CORPUS_ROOT, "manifest.json");

export function loadManifest(): CorpusManifest {
  const raw = readFileSync(MANIFEST_PATH, "utf8");
  return JSON.parse(raw) as CorpusManifest;
}

/** Manifest entries with absolute paths. Ingestion tests upload later. This function does not upload. */
export function fixtureCorpus(): CorpusEntry[] {
  const manifest = loadManifest();
  return manifest.files.map((file) => ({
    ...file,
    absolutePath: join(CORPUS_ROOT, file.path),
  }));
}

export function sha256File(absolutePath: string): { sha256: string; bytes: number } {
  const bytes = readFileSync(absolutePath);
  return { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length };
}
