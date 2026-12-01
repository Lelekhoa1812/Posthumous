"""ECAPA speaker embeddings for the private bench. Weights stay under .data/."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
import torchaudio

HERE = Path(__file__).resolve().parent
SAVED = HERE / ".data" / "ecapa"
CACHE = HERE / ".data" / "emb"
MODEL_ID = "speechbrain/spkrec-ecapa-voxceleb"


def load_classifier():
    os.environ.setdefault("HF_HOME", str(HERE / ".data" / "hf"))
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    torch.set_num_threads(4)
    SAVED.mkdir(parents=True, exist_ok=True)
    try:
        from speechbrain.inference.speaker import EncoderClassifier
    except ImportError:
        from speechbrain.pretrained import EncoderClassifier  # type: ignore
    return EncoderClassifier.from_hparams(source=MODEL_ID, savedir=str(SAVED), run_opts={"device": "cpu"})


def model_meta(classifier) -> dict:
    import speechbrain

    note = "Apache-2.0 (SpeechBrain ECAPA-TDNN, speechbrain/spkrec-ecapa-voxceleb)."
    found = None
    for path in SAVED.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in {".md", ".txt", ""}:
            continue
        if path.name.lower() not in {"readme.md", "license", "licence", "license.txt"}:
            continue
        text = path.read_text(errors="ignore")[:800].lower()
        if "apache" in text:
            found = path.name
            break
    if found:
        note = f"Apache-2.0. The local snapshot file {found} names the Apache licence."
    hparams = getattr(classifier, "hparams", None)
    revision = None
    link = SAVED / "embedding_model.ckpt"
    if link.is_symlink():
        parts = Path(os.readlink(link)).parts
        if "snapshots" in parts:
            revision = parts[parts.index("snapshots") + 1]
    return {
        "model": MODEL_ID,
        "revision": revision,
        "speechbrain": getattr(speechbrain, "__version__", "unknown"),
        "torch": torch.__version__,
        "licence": "Apache-2.0",
        "licenceNote": note,
        "savedir": str(SAVED),
        "hparams": str(type(hparams).__name__) if hparams is not None else None,
    }


class Embedder:
    def __init__(self) -> None:
        self.classifier = load_classifier()
        self.meta = model_meta(self.classifier)
        CACHE.mkdir(parents=True, exist_ok=True)

    def file(self, path: str) -> np.ndarray:
        src = Path(path)
        key = hashlib.sha1(f"{src.resolve()}:{src.stat().st_size}".encode()).hexdigest()
        cached = CACHE / f"{key}.npy"
        if cached.exists():
            return np.load(cached)
        vec = self._encode(src)
        np.save(cached, vec)
        return vec

    def _encode(self, path: Path) -> np.ndarray:
        audio, sr = sf.read(path, dtype="float32", always_2d=True)
        mono = audio.mean(axis=1)
        tensor = torch.from_numpy(np.ascontiguousarray(mono)).float().unsqueeze(0)
        if sr != 16000:
            tensor = torchaudio.functional.resample(tensor, int(sr), 16000)
        with torch.no_grad():
            emb = self.classifier.encode_batch(tensor)
        vec = emb.detach().cpu().numpy().astype(np.float64).reshape(-1)
        norm = float(np.linalg.norm(vec))
        if norm < 1e-12:
            return vec
        return vec / norm
