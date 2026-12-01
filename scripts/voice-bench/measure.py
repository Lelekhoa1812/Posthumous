"""Speaker, prosody, and bandwidth numbers for the Borman bench. Prints counts only."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import parselmouth
import soundfile as sf

from embed import Embedder

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
DATA = HERE / ".data"
OUT = REPO / "research_notes" / "voice-bench" / "borman-2026-12-01.json"


def dist(values: list[float]) -> dict:
    if not values:
        return {"n": 0}
    arr = np.array(values, dtype=float)
    return {
        "n": int(arr.size),
        "min": rnd(float(arr.min())),
        "p25": rnd(float(np.percentile(arr, 25))),
        "median": rnd(float(np.median(arr))),
        "p75": rnd(float(np.percentile(arr, 75))),
        "max": rnd(float(arr.max())),
        "mean": rnd(float(arr.mean())),
    }


def rnd(n: float) -> float:
    return round(n, 4)


def centroid(rows: list[np.ndarray]) -> np.ndarray:
    mean = np.mean(np.stack(rows), axis=0)
    return mean / max(float(np.linalg.norm(mean)), 1e-12)


def rates(genuine: list[float], impostor: list[float], threshold: float) -> dict:
    g = np.array(genuine, dtype=float)
    i = np.array(impostor, dtype=float)
    return {
        "threshold": rnd(threshold),
        "genuine_n": int(g.size),
        "impostor_n": int(i.size),
        "false_reject": rnd(float(np.mean(g < threshold))) if g.size else None,
        "false_accept": rnd(float(np.mean(i >= threshold))) if i.size else None,
    }


def eer(genuine: list[float], impostor: list[float]) -> dict:
    scores = np.unique(np.concatenate([np.array(genuine), np.array(impostor)]))
    best = None
    for threshold in scores:
        row = rates(genuine, impostor, float(threshold))
        gap = abs((row["false_accept"] or 0) - (row["false_reject"] or 0))
        if best is None or gap < best["gap"]:
            best = {**row, "gap": rnd(gap)}
    return best or {}


def audio_stats(path: str, text: str) -> dict:
    audio, sr = sf.read(path, dtype="float32", always_2d=True)
    samples = audio.mean(axis=1)
    dur = len(samples) / sr if sr else 0
    rms = float(np.sqrt(np.mean(samples * samples) + 1e-18))
    frame = max(1, int(0.02 * sr))
    hops = [float(np.sqrt(np.mean(samples[i : i + frame] ** 2))) for i in range(0, max(1, len(samples) - frame), frame)]
    hop = np.array(hops) if hops else np.array([0.0])
    pause = float(np.mean(hop < (0.2 * np.percentile(hop, 95))))
    words = len(text.split())
    window = samples * np.hanning(len(samples))
    power = np.abs(np.fft.rfft(window)) ** 2
    freqs = np.fft.rfftfreq(len(samples), 1 / sr)
    above = float(power[freqs >= 8000].sum()) / (float(power.sum()) + 1e-18)
    sound = parselmouth.Sound(path)
    pitch = sound.to_pitch(time_step=0.01, pitch_floor=60, pitch_ceiling=500)
    f0 = pitch.selected_array["frequency"]
    voiced = f0[f0 > 0]
    return {
        "sr": int(sr),
        "duration_s": rnd(dur),
        "wpm": rnd(words / dur * 60) if dur else None,
        "pause_ratio": rnd(pause),
        "loudness_dbfs": rnd(20 * np.log10(rms)),
        "f0_median": rnd(float(np.median(voiced))) if voiced.size else None,
        "f0_iqr": rnd(float(np.percentile(voiced, 75) - np.percentile(voiced, 25))) if voiced.size else None,
        "energy_above_8khz": rnd(above),
    }


def gap(real: dict, other: dict, key: str) -> dict:
    base = real.get(key)
    value = other.get(key)
    if not isinstance(base, (int, float)) or not isinstance(value, (int, float)) or base == 0:
        return {"absolute": None, "relative": None}
    delta = float(value) - float(base)
    return {"absolute": rnd(delta), "relative": rnd(delta / float(base))}


def prosody_summary(items: list[dict]) -> dict:
    keys = ["wpm", "pause_ratio", "loudness_dbfs", "f0_median", "f0_iqr", "energy_above_8khz"]
    out = {"n": len(items)}
    for key in keys:
        vals = [float(item[key]) for item in items if isinstance(item.get(key), (int, float))]
        out[key] = dist(vals)
    rates_sr = sorted({item.get("sr") for item in items})
    out["sample_rates"] = rates_sr
    return out


def main() -> None:
    manifest = json.loads((DATA / "manifest.json").read_text())
    embedder = Embedder()
    sets: dict = manifest["sets"]
    vectors: dict[str, list[np.ndarray]] = {}
    acoustics: dict[str, list[dict]] = {}
    for name, items in sets.items():
        if name == "scribe_floor":
            continue
        vectors[name] = []
        acoustics[name] = []
        for item in items:
            vectors[name].append(embedder.file(item["path16"]))
            row = audio_stats(item["pathNative"], item.get("text") or "")
            row["id"] = item["id"]
            acoustics[name].append(row)
        print(f"measured {name} n={len(items)}", flush=True)
    centre = centroid(vectors["train"])
    cosine: dict[str, list[float]] = {name: [rnd(float(np.dot(vec, centre))) for vec in rows] for name, rows in vectors.items()}
    genuine = cosine.get("heldout", [])
    impostor = cosine.get("interviewer", []) + cosine.get("schirra", [])
    eer_row = eer(genuine, impostor) if genuine and impostor else {}
    providers = {}
    for tag in ("fish", "eleven"):
        synth = cosine.get(f"{tag}_heldout", [])
        if not synth or not genuine:
            continue
        likeness = float(np.percentile(genuine, 10))
        providers[tag] = {
            "cosine": dist(synth),
            "at_eer": {**rates(genuine, impostor, float(eer_row.get("threshold", 0))), "synth_reject": rnd(float(np.mean(np.array(synth) < float(eer_row.get("threshold", 0)))))},
            "at_floor_0_25": {**rates(genuine, impostor, 0.25), "synth_reject": rnd(float(np.mean(np.array(synth) < 0.25)))},
            "at_genuine_p10": {**rates(genuine, impostor, likeness), "synth_reject": rnd(float(np.mean(np.array(synth) < likeness)))},
            "proposed_threshold": rnd(likeness),
            "proposed_rule": "Reject a clip below the genuine held-out 10th percentile. This is a likeness cut for this subject, not the 0.25 same-speaker floor.",
        }
    real_prosody = prosody_summary(acoustics.get("heldout", []))
    prosody = {"heldout": real_prosody}
    for tag in ("fish", "eleven"):
        block = prosody_summary(acoustics.get(f"{tag}_heldout", []))
        if block["n"] == 0:
            continue
        prosody[f"{tag}_heldout"] = block
        prosody[f"{tag}_gap_vs_heldout"] = {key: gap(real_prosody[key], block[key], "median") for key in ("wpm", "pause_ratio", "loudness_dbfs", "f0_median", "f0_iqr", "energy_above_8khz")}
    round_trip = {}
    for name, items in sets.items():
        scored = [item for item in items if "tokenErrorRate" in item]
        if not scored:
            continue
        round_trip[name] = {
            "n": len(scored),
            "pass": sum(1 for item in scored if item.get("roundTripPass")),
            "token": dist([float(item["tokenErrorRate"]) for item in scored]),
            "char": dist([float(item["charErrorRate"]) for item in scored]),
            "tone": dist([float(item["toneErrorRate"]) for item in scored if isinstance(item.get("toneErrorRate"), (int, float))]),
        }
    selection_path = DATA / "selection.json"
    selection = json.loads(selection_path.read_text()) if selection_path.exists() else {}
    clips = []
    for name, items in sets.items():
        cos = cosine.get(name, [])
        ac = acoustics.get(name, [])
        for i, item in enumerate(items):
            clips.append({
                "set": name,
                "id": item.get("id"),
                "text": item.get("text"),
                "durationMs": item.get("durationMs"),
                "cosine": cos[i] if i < len(cos) else None,
                "tokenErrorRate": item.get("tokenErrorRate"),
                "charErrorRate": item.get("charErrorRate"),
                "toneErrorRate": item.get("toneErrorRate"),
                "roundTripPass": item.get("roundTripPass"),
                "acoustic": ac[i] if i < len(ac) else None,
            })
    body = {
        "subject": "Frank Borman",
        "date": "2026-12-01",
        "privateTest": True,
        "method": {
            "bormanSource": selection.get("source", {}).get("borman"),
            "schirraSource": selection.get("source", {}).get("schirra"),
            "windows": selection.get("windows"),
            "cleanLevel": selection.get("level"),
            "schirraLevel": selection.get("schirraLevel"),
            "trainClips": len(selection.get("train", [])),
            "heldoutClips": len(selection.get("heldout", [])),
            "interviewerClips": len(selection.get("interviewer", [])),
            "schirraClips": len(selection.get("schirra", [])),
            "note": "Cosine is the clip embedding against the mean of the train embeddings. The EER threshold is fit on real held-out speech versus interviewer and Schirra clips.",
        },
        "speakerModel": embedder.meta,
        "cosine": {name: dist(values) for name, values in cosine.items()},
        "cosineClips": cosine,
        "eer": eer_row,
        "providers": providers,
        "prosody": prosody,
        "roundTrip": round_trip,
        "listening": manifest.get("listening", []),
        "clones": manifest.get("clones", []),
        "clips": clips,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(body, indent=2))
    (DATA / "measure.json").write_text(json.dumps(body, indent=2))
    print(f"wrote {OUT}", flush=True)


if __name__ == "__main__":
    main()
