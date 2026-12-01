import type { StyleProfile } from "../types";

export type StyleSegment = {
  id: string;
  text: string;
  language: "en" | "vi" | "mixed";
  version?: number;
  startMs?: number;
  endMs?: number;
  words?: { text: string; startMs: number; endMs: number }[];
};

export type BuildStyleProfileOpts = {
  locale: string;
  relationshipScope: string | null;
  minCount?: number;
};

export type StyleGuide = {
  relationshipScope: string | null;
  addressTerms: string[];
  signaturePhrases: { text: string; usageHint: string; ratePer100Words: number }[];
  fillers: { text: string; maxPer100Words: number }[];
  targetSentenceLength: { meanWords: number; p50Words: number };
  selfReferenceTerm: string | null;
  questionRate: number | null;
  codeSwitchLanguages: string[];
};

export type PersonaVersionRef = {
  id: string;
  state: string;
  styleProfile: StyleProfile;
};