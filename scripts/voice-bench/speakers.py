"""Cluster candidate clips into two speakers. Prints counts only."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

from embed import Embedder


def kmeans(x: np.ndarray, rounds: int = 25) -> np.ndarray:
    if len(x) < 2:
        return np.zeros(len(x), dtype=np.int64)
    seed = int(np.argmin(x @ x[0]))
    if seed == 0:
        seed = 1
    centres = np.stack([x[0], x[seed]])
    labels = np.zeros(len(x), dtype=np.int64)
    for _ in range(rounds):
        labels = (x @ centres.T).argmax(axis=1)
        for k in (0, 1):
            members = x[labels == k]
            if len(members) == 0:
                centres[k] = x[int(np.argmax(np.linalg.norm(x - centres[k], axis=1)))]
                continue
            mean = members.mean(axis=0)
            centres[k] = mean / max(float(np.linalg.norm(mean)), 1e-12)
    # Stable id: cluster 0 is the one with more clips.
    if int((labels == 0).sum()) < int((labels == 1).sum()):
        labels = 1 - labels
    return labels


def main() -> None:
    path = Path(sys.argv[1])
    data = json.loads(path.read_text())
    embedder = Embedder()
    for key in ("borman", "schirra"):
        clips = data[key]
        matrix = np.stack([embedder.file(c["path16"]) for c in clips])
        labels = kmeans(matrix)
        for clip, label in zip(clips, labels):
            clip["cluster"] = int(label)
        print(f"{key} n={len(clips)} c0={int((labels == 0).sum())} c1={int((labels == 1).sum())}", flush=True)
    path.write_text(json.dumps(data))


if __name__ == "__main__":
    main()
