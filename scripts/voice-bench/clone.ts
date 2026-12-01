import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createCloner, createSynthesiser, createTranscriber, encodeWav, scoreRoundTrip, type FishSample, type VoiceRef } from "@posthumous/voice";
import { ROUND_TRIP_PROBES } from "@posthumous/voice";
import { cloneRoundTripThresholds } from "../../packages/voice/src/quality.ts";
import { DATA, REPO, decodeWav, loadDotEnv, loadMonoWav, transcode, voiceDeps, voiceFailure, withVoiceRetry } from "./lib";

interface SelClip {
  id: string;
  text: string;
  durationMs: number;
  path16: string;
  path48: string;
}

interface Selection {
  train: SelClip[];
  heldout: SelClip[];
  interviewer: SelClip[];
  schirra: SelClip[];
}

interface PublicClone {
  label: string;
  provider: string;
  voiceId?: string;
  status: "created" | "refused";
  reason?: string;
  code?: string;
  httpStatus?: number | null;
  vendorCode?: string | null;
}

interface StoredRef {
  label: string;
  provider: VoiceRef["provider"];
  voiceId: string;
  keyFp: string;
}

interface Item {
  id: string;
  set: string;
  text: string;
  path16: string;
  pathNative: string;
  durationMs: number;
  tokenErrorRate?: number;
  charErrorRate?: number;
  toneErrorRate?: number | null;
  roundTripPass?: boolean;
}

const CLONES_PATH = path.join(REPO, "research_notes/voice-bench/clones.json");
const REFS_PATH = path.join(DATA, "refs.json");

async function main(): Promise<void> {
  loadDotEnv();
  await mkdir(path.join(REPO, "research_notes/voice-bench"), { recursive: true });
  const selection = JSON.parse(await readFile(path.join(DATA, "selection.json"), "utf8")) as Selection;
  const samples = await fishSamples(selection.train);
  const refs = await loadRefs();
  const clones = await loadClones();
  const deps = voiceDeps();
  const cloner = createCloner(deps);

  if (!refs.some((r) => r.provider === "elevenlabs")) {
    const keys = await cloner.elevenCloneKeys();
    if (keys.length === 0) {
      upsert(clones, {
        label: "bench-borman-el",
        provider: "elevenlabs",
        status: "refused",
        reason: "The capability probe reported instant voice cloning is off on every configured key. No ElevenLabs clone was created.",
        code: "capability",
      });
      await saveClones(clones);
      process.stdout.write("elevenlabs refused by capability probe\n");
    } else {
      try {
        const created = await cloner.clone({ label: "bench-borman-el", samples, language: "en" });
        if (created.ref.provider !== "elevenlabs") {
          refs.push(stored("bench-borman-el", created.ref));
          upsert(clones, { label: "bench-borman-el", provider: created.ref.provider, voiceId: created.ref.voiceId, status: "created" });
          await saveRefs(refs);
          await saveClones(clones);
          throw new Error("clone call did not return an ElevenLabs voice; stopped before any retry");
        }
        refs.push(stored("bench-borman-el", created.ref));
        upsert(clones, { label: "bench-borman-el", provider: "elevenlabs", voiceId: created.ref.voiceId, status: "created" });
        await saveRefs(refs);
        await saveClones(clones);
        process.stdout.write("elevenlabs clone created\n");
      } catch (e) {
        const fail = voiceFailure(e);
        if (!clones.some((c) => c.label === "bench-borman-el" && c.status === "created")) {
          upsert(clones, {
            label: "bench-borman-el",
            provider: "elevenlabs",
            status: "refused",
            reason: "The provider refused the clone. No bypass was attempted.",
            code: fail.code,
            httpStatus: fail.status,
            vendorCode: fail.vendorCode,
          });
          await saveClones(clones);
        }
        process.stdout.write(`elevenlabs stopped ${fail.code} ${fail.httpStatus ?? ""} ${fail.vendorCode ?? ""}\n`);
      }
    }
  }

  if (!refs.some((r) => r.label === "bench-borman-fish")) {
    try {
      const created = await cloner.clone({ label: "bench-borman-fish", samples, language: "en", prefer: "fish_audio" });
      refs.push(stored("bench-borman-fish", created.ref));
      upsert(clones, { label: "bench-borman-fish", provider: created.ref.provider, voiceId: created.ref.voiceId, status: "created" });
      await saveRefs(refs);
      await saveClones(clones);
      process.stdout.write("fish clone created\n");
    } catch (e) {
      const fail = voiceFailure(e);
      let createdOk = false;
      let recorded = false;
      if (fail.code === "invalid_audio" || fail.code === "invalid_request") {
        try {
          process.stdout.write("fish rejected the clip list; retrying once with longer joined samples\n");
          const joined = await joinedSamples(selection.train);
          const created = await cloner.clone({ label: "bench-borman-fish", samples: joined, language: "en", prefer: "fish_audio" });
          refs.push(stored("bench-borman-fish", created.ref));
          upsert(clones, { label: "bench-borman-fish", provider: created.ref.provider, voiceId: created.ref.voiceId, status: "created" });
          await saveRefs(refs);
          await saveClones(clones);
          createdOk = true;
          process.stdout.write("fish clone created from joined samples\n");
        } catch (e2) {
          const again = voiceFailure(e2);
          upsert(clones, {
            label: "bench-borman-fish",
            provider: "fish_audio",
            status: "refused",
            reason: "The provider refused the clone after one joined-sample retry. No bypass was attempted.",
            code: again.code,
            httpStatus: again.status,
            vendorCode: again.vendorCode,
          });
          await saveClones(clones);
          recorded = true;
          process.stdout.write(`fish stopped ${again.code} ${again.httpStatus ?? ""} ${again.vendorCode ?? ""}\n`);
        }
      }
      if (!createdOk && !recorded && !refs.some((r) => r.label === "bench-borman-fish")) {
        upsert(clones, {
          label: "bench-borman-fish",
          provider: "fish_audio",
          status: "refused",
          reason: "The provider refused the clone. No bypass was attempted.",
          code: fail.code,
          httpStatus: fail.status,
          vendorCode: fail.vendorCode,
        });
        await saveClones(clones);
        process.stdout.write(`fish stopped ${fail.code} ${fail.httpStatus ?? ""} ${fail.vendorCode ?? ""}\n`);
      }
    }
  }

  const tts = createSynthesiser(voiceDeps());
  const stt = createTranscriber(voiceDeps());
  const sets: Record<string, Item[]> = {
    train: selection.train.map(realItem),
    heldout: selection.heldout.map(realItem),
    interviewer: selection.interviewer.map(realItem),
    schirra: selection.schirra.map(realItem),
  };
  sets.scribe_floor = [];
  for (let i = 0; i < selection.heldout.length; i += 1) {
    const clip = selection.heldout[i];
    if (!clip) continue;
    const scored = await rescoreReal(stt, clip);
    sets.scribe_floor.push(scored);
    process.stdout.write(`scribe floor ${i + 1}/${selection.heldout.length}\n`);
  }

  for (const ref of refs) {
    const tag = ref.provider === "fish_audio" ? "fish" : "eleven";
    sets[`${tag}_heldout`] = [];
    sets[`${tag}_probe`] = [];
    const voice: VoiceRef = { provider: ref.provider, keyFp: ref.keyFp, voiceId: ref.voiceId };
    for (let i = 0; i < selection.heldout.length; i += 1) {
      const clip = selection.heldout[i];
      if (!clip) continue;
      const item = await synth(tts, stt, voice, tag, `heldout-${clip.id}`, clip.text, "en");
      sets[`${tag}_heldout`]?.push(item);
      process.stdout.write(`synth ${tag} heldout ${i + 1}/${selection.heldout.length}\n`);
    }
    for (const lang of ["en", "vi"] as const) {
      const texts = ROUND_TRIP_PROBES[lang];
      for (let i = 0; i < texts.length; i += 1) {
        const text = texts[i];
        if (!text) continue;
        const item = await synth(tts, stt, voice, tag, `probe-${lang}-${String(i + 1).padStart(2, "0")}`, text, lang);
        sets[`${tag}_probe`]?.push(item);
        process.stdout.write(`synth ${tag} probe ${lang} ${i + 1}/${texts.length}\n`);
      }
    }
  }

  const listen = await writeListening(selection.heldout, sets.fish_heldout ?? []);
  const manifest = { sets, listening: listen, clones };
  await writeFile(path.join(DATA, "manifest.json"), JSON.stringify(manifest, null, 2));
  process.stdout.write("manifest written\n");
}

function realItem(clip: SelClip): Item {
  return {
    id: clip.id,
    set: clip.id.split("-")[0] ?? "real",
    text: clip.text,
    path16: clip.path16,
    pathNative: clip.path48,
    durationMs: clip.durationMs,
  };
}

async function fishSamples(clips: SelClip[]): Promise<FishSample[]> {
  const out: FishSample[] = [];
  for (const clip of clips) {
    const bytes = new Uint8Array(await readFile(clip.path48));
    out.push({ bytes, mime: "audio/wav", filename: `${clip.id}.wav`, durationMs: clip.durationMs, transcript: clip.text });
  }
  return out;
}

async function joinedSamples(clips: SelClip[]): Promise<FishSample[]> {
  const groups = bucket(clips, 4);
  const out: FishSample[] = [];
  for (let g = 0; g < groups.length; g += 1) {
    const group = groups[g];
    if (!group?.length) continue;
    const parts: Float32Array[] = [];
    const texts: string[] = [];
    let rate = 48000;
    for (const clip of group) {
      const wav = loadMonoWav(clip.path48);
      rate = wav.sampleRate;
      if (parts.length) parts.push(new Float32Array(Math.round(rate * 0.15)));
      parts.push(wav.samples);
      texts.push(clip.text);
    }
    const frames = parts.reduce((n, p) => n + p.length, 0);
    const merged = new Float32Array(frames);
    let offset = 0;
    for (const part of parts) {
      merged.set(part, offset);
      offset += part.length;
    }
    out.push({
      bytes: encodeWav(merged, rate),
      mime: "audio/wav",
      filename: `bench-joined-${g + 1}.wav`,
      durationMs: Math.round((frames / rate) * 1000),
      transcript: texts.join(" "),
    });
  }
  return out;
}

function bucket<T>(items: T[], n: number): T[][] {
  const groups: T[][] = Array.from({ length: n }, () => []);
  items.forEach((item, i) => {
    const idx = Math.min(n - 1, Math.floor((i * n) / items.length));
    groups[idx]?.push(item);
  });
  return groups.filter((g) => g.length > 0);
}

async function rescoreReal(stt: ReturnType<typeof createTranscriber>, clip: SelClip): Promise<Item> {
  const bytes = new Uint8Array(await readFile(clip.path16));
  const heard = await withVoiceRetry(() =>
    stt.transcribe({ bytes, mime: "audio/wav", filename: `${clip.id}.wav`, durationMs: clip.durationMs }, { language: "en" }),
  );
  const score = scoreRoundTrip(clip.text, heard.text, "en", cloneRoundTripThresholds("en"));
  return { ...realItem(clip), tokenErrorRate: score.tokenErrorRate, charErrorRate: score.charErrorRate, toneErrorRate: score.toneErrorRate, roundTripPass: score.pass };
}

async function synth(
  tts: ReturnType<typeof createSynthesiser>,
  stt: ReturnType<typeof createTranscriber>,
  voice: VoiceRef,
  tag: string,
  stem: string,
  text: string,
  lang: "en" | "vi",
): Promise<Item> {
  const dir = path.join(DATA, "synth", tag);
  await mkdir(dir, { recursive: true });
  const nativePath = path.join(dir, `${stem}.wav`);
  const path16 = path.join(dir, `${stem}-16k.wav`);
  const saved = await loadOrSpeak(tts, voice, text, lang, dir, stem);
  const bytes = saved.bytes;
  const mime = saved.mime;
  try {
    await readFile(nativePath);
  } catch {
    decodeWav(saved.file, nativePath);
  }
  try {
    await readFile(path16);
  } catch {
    transcode(nativePath, path16, 16000);
  }
  const wav = loadMonoWav(path16);
  let tokenErrorRate: number | undefined;
  let charErrorRate: number | undefined;
  let toneErrorRate: number | null | undefined;
  let roundTripPass: boolean | undefined;
  const scorePath = path.join(dir, `${stem}.score.json`);
  try {
    const cached = JSON.parse(await readFile(scorePath, "utf8")) as Item;
    tokenErrorRate = cached.tokenErrorRate;
    charErrorRate = cached.charErrorRate;
    toneErrorRate = cached.toneErrorRate;
    roundTripPass = cached.roundTripPass;
  } catch {
    const heard = await withVoiceRetry(() =>
      stt.transcribe(
        { bytes, mime, filename: `${stem}${mime === "audio/wav" ? ".wav" : ".mp3"}`, durationMs: Math.round(wav.durationMs) },
        { language: lang },
      ),
    );
    const score = scoreRoundTrip(text, heard.text, lang, cloneRoundTripThresholds(lang));
    tokenErrorRate = score.tokenErrorRate;
    charErrorRate = score.charErrorRate;
    toneErrorRate = score.toneErrorRate;
    roundTripPass = score.pass;
    await writeFile(scorePath, JSON.stringify({ tokenErrorRate, charErrorRate, toneErrorRate, roundTripPass }));
  }
  return {
    id: stem,
    set: `${tag}`,
    text,
    path16,
    pathNative: nativePath,
    durationMs: Math.round(wav.durationMs),
    tokenErrorRate,
    charErrorRate,
    toneErrorRate,
    roundTripPass,
  };
}

async function loadOrSpeak(
  tts: ReturnType<typeof createSynthesiser>,
  voice: VoiceRef,
  text: string,
  lang: "en" | "vi",
  dir: string,
  stem: string,
): Promise<{ bytes: Uint8Array; mime: "audio/mpeg" | "audio/wav" | "audio/ogg"; file: string }> {
  for (const ext of ["mp3", "wav", "ogg"] as const) {
    const file = path.join(dir, `${stem}.${ext}`);
    try {
      const bytes = new Uint8Array(await readFile(file));
      const mime = ext === "mp3" ? "audio/mpeg" : ext === "ogg" ? "audio/ogg" : "audio/wav";
      return { bytes, mime, file };
    } catch {
      // try the next extension
    }
  }
  const audio = await withVoiceRetry(() => tts.speak(voice, text, { language: lang }));
  const ext = audio.mime === "audio/wav" ? "wav" : audio.mime === "audio/ogg" ? "ogg" : "mp3";
  const file = path.join(dir, `${stem}.${ext}`);
  await writeFile(file, audio.bytes);
  return { bytes: audio.bytes, mime: audio.mime, file };
}

async function writeListening(real: SelClip[], fish: Item[]): Promise<string[]> {
  const dir = path.join(DATA, "listen");
  await mkdir(dir, { recursive: true });
  const out: string[] = [];
  const n = Math.min(4, real.length, fish.length);
  for (let i = 0; i < n; i += 1) {
    const r = real[i];
    const f = fish[i];
    if (!r || !f) continue;
    const realDest = path.join(dir, `real-${String(i + 1).padStart(2, "0")}.wav`);
    const fishDest = path.join(dir, `fish-${String(i + 1).padStart(2, "0")}.wav`);
    await copyFile(r.path48, realDest);
    await copyFile(f.pathNative, fishDest);
    out.push(path.relative(REPO, realDest), path.relative(REPO, fishDest));
  }
  return out;
}

function stored(label: string, ref: VoiceRef): StoredRef {
  return { label, provider: ref.provider, voiceId: ref.voiceId, keyFp: ref.keyFp };
}

function upsert(clones: PublicClone[], row: PublicClone): void {
  const idx = clones.findIndex((c) => c.label === row.label);
  if (idx >= 0) clones[idx] = row;
  else clones.push(row);
}

async function loadClones(): Promise<PublicClone[]> {
  try {
    const body = JSON.parse(await readFile(CLONES_PATH, "utf8")) as { clones?: PublicClone[] };
    return body.clones ?? [];
  } catch {
    return [];
  }
}

async function saveClones(clones: PublicClone[]): Promise<void> {
  await writeFile(CLONES_PATH, JSON.stringify({ subject: "Frank Borman", privateTest: true, clones }, null, 2));
}

async function loadRefs(): Promise<StoredRef[]> {
  try {
    return JSON.parse(await readFile(REFS_PATH, "utf8")) as StoredRef[];
  } catch {
    return [];
  }
}

async function saveRefs(refs: StoredRef[]): Promise<void> {
  await writeFile(REFS_PATH, JSON.stringify(refs, null, 2));
}

main().catch((e: unknown) => {
  const fail = voiceFailure(e);
  process.stderr.write(`clone failed ${fail.code} ${fail.message}\n`);
  process.exit(1);
});
