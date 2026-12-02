"""Speaker similarity for fish-model-ab.ts output: ECAPA cosine of each synthetic line against the centroid of the
Borman training clips, beside the genuine held-out recordings scored the same way. Numbers only."""
from __future__ import annotations

import json
from pathlib import Path

import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from embed import Embedder  # noqa: E402

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
DATA = HERE / ".data"
OUT = REPO / "research_notes/voice-bench/fish-model-ab.json"


def main() -> None:
    selection = json.loads((DATA / "selection.json").read_text())
    ab = json.loads(OUT.read_text())
    emb = Embedder()
    train = [emb.file(c["path16"]) for c in selection["train"]]
    centre = np.mean(train, axis=0)
    centre = centre / np.linalg.norm(centre)
    genuine = [float(np.dot(emb.file(c["path16"]), centre)) for c in selection["heldout"]]
    impostor = [float(np.dot(emb.file(c["path16"]), centre)) for c in selection["interviewer"] + selection["schirra"]]
    by_model: dict[str, list[float]] = {}
    for row in ab["rows"]:
        path = REPO / row["file"]
        score = float(np.dot(emb.file(str(path)), centre))
        row["speakerCosine"] = round(score, 4)
        by_model.setdefault(f'{row["model"]}-{row["lang"]}', []).append(score)
    q = lambda v, p: round(float(np.percentile(v, p)), 4)
    ab["speaker"] = {
        "genuineHeldout": {"n": len(genuine), "min": q(genuine, 0), "p10": q(genuine, 10), "median": q(genuine, 50)},
        "impostor": {"n": len(impostor), "max": q(impostor, 100), "median": q(impostor, 50)},
        "synthetic": {k: {"n": len(v), "min": q(v, 0), "median": q(v, 50), "max": q(v, 100)} for k, v in sorted(by_model.items())},
    }
    OUT.write_text(json.dumps(ab, indent=2) + "\n")
    print(json.dumps(ab["speaker"], indent=2))


if __name__ == "__main__":
    main()
