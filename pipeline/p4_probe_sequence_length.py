"""Check if encoder max sequence length explains P1 similarity differences."""

from __future__ import annotations

import csv
import json
from pathlib import Path

import numpy as np
from sentence_transformers import SentenceTransformer


ROOT = Path(__file__).resolve().parents[1]
TARGETS = ("dna_minor_038beda512", "dna_minor_f1d7f6d435")


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    texts = list(read(ROOT / "data/processed/dna_texts.csv"))[:20]
    ids = {row["id"] for row in texts}
    rules = {row["id"]: row for row in read(ROOT / "data/processed/dna_rules.csv")}
    stored = {(row["text_id"], row["rule_id"]): float(row["similarity"])
              for row in read(ROOT / "data/processed/dna_similarity.csv")
              if row["text_id"] in ids and row["rule_id"] in TARGETS}
    inputs = [f"Context: {row['context'].strip()}\nText: {row['raw_text'].strip()}"
              if row["context"].strip() else row["raw_text"].strip() for row in texts]
    model = SentenceTransformer("sentence-transformers/all-roberta-large-v1", device="cuda")
    default = model.max_seq_length
    output = {"default_max_seq_length": default, "variants": {}}
    for length in (128, 256, 512):
        model.max_seq_length = length
        embedded_texts = model.encode(inputs, batch_size=20, show_progress_bar=False,
                                      normalize_embeddings=True, convert_to_numpy=True)
        embedded_rules = model.encode([rules[i]["rule_text"] for i in TARGETS],
                                      batch_size=2, show_progress_bar=False,
                                      normalize_embeddings=True, convert_to_numpy=True)
        scores = embedded_texts @ embedded_rules.T
        output["variants"][str(length)] = {
            rule_id: {"mean_abs_p1_difference": float(np.mean(np.abs(
                scores[:, j] - [stored[(row["id"], rule_id)] for row in texts]))),
                      "first_score": float(scores[0, j])}
            for j, rule_id in enumerate(TARGETS)
        }
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
