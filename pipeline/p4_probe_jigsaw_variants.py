"""Test plausible Jigsaw embedding batch/input choices against stored P1 scores."""

from __future__ import annotations

import csv
import json
from pathlib import Path

import numpy as np
from sentence_transformers import SentenceTransformer


ROOT = Path(__file__).resolve().parents[1]


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    shared = ROOT / "shared_inputs/rule_similarity"
    texts = list(read(shared / "jigsaw_texts.csv"))[:50]
    rules = list(read(shared / "jigsaw_rules.csv"))
    target_rules = [row for row in rules if row["level"] == "minor"]
    ids = {row["id"] for row in texts}
    target_ids = {row["id"] for row in target_rules}
    stored = {(row["text_id"], row["rule_id"]): float(row["similarity"])
              for row in read(ROOT / "data/processed/jigsaw_similarity.csv")
              if row["text_id"] in ids and row["rule_id"] in target_ids}
    model = SentenceTransformer("sentence-transformers/all-roberta-large-v1", device="cuda")
    output = {}
    for input_name in ("raw", "context_prefix"):
        inputs = [row["raw_text"] if input_name == "raw" else
                  f"Context: {row['context']}\nText: {row['raw_text']}"
                  for row in texts]
        t = model.encode(inputs, normalize_embeddings=True, show_progress_bar=False)
        for rule_name, selected in (("minor2", target_rules), ("all3", rules)):
            r = model.encode([row["rule_text"] for row in selected],
                             normalize_embeddings=True, show_progress_bar=False)
            scores = t @ r.T
            distances = []
            for i, text in enumerate(texts):
                for j, rule in enumerate(selected):
                    if rule["id"] in target_ids:
                        distances.append(abs(float(scores[i, j]) - stored[(text["id"], rule["id"])]))
            output[f"{input_name}_{rule_name}"] = {
                "mean_abs": float(np.mean(distances)),
                "max_abs": float(np.max(distances)),
            }
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
