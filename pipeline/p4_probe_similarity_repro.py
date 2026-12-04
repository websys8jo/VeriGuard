"""Probe whether CPU/GPU inference explains stored P1 similarity drift."""

from __future__ import annotations

import csv
import json
from pathlib import Path

import numpy as np
from sentence_transformers import SentenceTransformer


ROOT = Path(__file__).resolve().parents[1]
SOURCE = "dna"
TARGETS = ("dna_minor_038beda512", "dna_minor_f1d7f6d435")


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    texts = list(read(ROOT / "data/processed/dna_texts.csv"))[:20]
    rules = {row["id"]: row for row in read(ROOT / "data/processed/dna_rules.csv")}
    ids = {row["id"] for row in texts}
    stored = {(row["text_id"], row["rule_id"]): float(row["similarity"])
              for row in read(ROOT / "data/processed/dna_similarity.csv")
              if row["text_id"] in ids and row["rule_id"] in TARGETS}
    inputs = [f"Context: {row['context'].strip()}\nText: {row['raw_text'].strip()}"
              if row["context"].strip() else row["raw_text"].strip() for row in texts]
    results = {}
    for device in ("cpu", "cuda"):
        model = SentenceTransformer("sentence-transformers/all-roberta-large-v1", device=device)
        t = model.encode(inputs, batch_size=20, show_progress_bar=False,
                         normalize_embeddings=True, convert_to_numpy=True)
        r = model.encode([rules[rule_id]["rule_text"] for rule_id in TARGETS],
                         batch_size=2, show_progress_bar=False,
                         normalize_embeddings=True, convert_to_numpy=True)
        results[device] = t @ r.T
        del model
    summary = {}
    for j, rule_id in enumerate(TARGETS):
        baseline = np.array([stored[(row["id"], rule_id)] for row in texts])
        cpu = results["cpu"][:, j]
        gpu = results["cuda"][:, j]
        summary[rule_id] = {
            "n": len(texts),
            "cpu_vs_p1_mean_abs": float(np.mean(np.abs(cpu - baseline))),
            "gpu_vs_p1_mean_abs": float(np.mean(np.abs(gpu - baseline))),
            "cpu_vs_gpu_mean_abs": float(np.mean(np.abs(cpu - gpu))),
            "cpu_vs_gpu_max_abs": float(np.max(np.abs(cpu - gpu))),
            "sample": [{"text_id": texts[i]["id"], "p1": float(baseline[i]),
                        "cpu": float(cpu[i]), "gpu": float(gpu[i])}
                       for i in range(min(3, len(texts)))],
        }
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
