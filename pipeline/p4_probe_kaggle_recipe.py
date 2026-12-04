"""Reproduce the P1 teammate's exact Kaggle DNA similarity cell on a dev sample."""

from __future__ import annotations

import csv
import json
import argparse
from pathlib import Path

import numpy as np
from sentence_transformers import SentenceTransformer


ROOT = Path(__file__).resolve().parents[1]
TARGETS = {
    "dna": ("dna_minor_038beda512", "dna_minor_f1d7f6d435"),
    "jigsaw": ("jigsaw_minor_677797f76c2c", "jigsaw_minor_560931914f54"),
}


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=TARGETS, default="dna")
    args = parser.parse_args()
    targets = TARGETS[args.source]
    shared = ROOT / "shared_inputs/rule_similarity"
    texts = list(read(shared / f"{args.source}_texts.csv"))[:20]
    rules = list(read(shared / f"{args.source}_rules.csv"))
    ids = {row["id"] for row in texts}
    stored = {(row["text_id"], row["rule_id"]): float(row["similarity"])
              for row in read(ROOT / f"data/processed/{args.source}_similarity.csv")
              if row["text_id"] in ids and row["rule_id"] in targets}
    sentences = [
        row["raw_text"] if args.source == "jigsaw" else
        (f"Context: {row['context']}\nText: {row['raw_text']}"
         if row["context"].strip() else row["raw_text"])
        for row in texts
    ]
    model = SentenceTransformer("sentence-transformers/all-roberta-large-v1", device="cuda")
    text_vectors = model.encode(sentences, batch_size=16, normalize_embeddings=True,
                                show_progress_bar=False)
    rule_vectors = model.encode([row["rule_text"] for row in rules],
                                normalize_embeddings=True, show_progress_bar=False)
    scores = (text_vectors @ rule_vectors.T).clip(-1, 1)
    report = {"model_max_seq_length": model.max_seq_length, "texts": len(texts),
              "rules": len(rules), "targets": {}}
    for rule_id in targets:
        j = next(i for i, row in enumerate(rules) if row["id"] == rule_id)
        originals = np.array([stored[(row["id"], rule_id)] for row in texts])
        difference = scores[:, j] - originals
        report["targets"][rule_id] = {
            "mean_abs_difference": float(np.mean(np.abs(difference))),
            "max_abs_difference": float(np.max(np.abs(difference))),
            "first_p1": float(originals[0]),
            "first_replay": float(scores[0, j]),
        }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
