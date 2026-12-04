"""Replay the P1 Jigsaw Kaggle similarity recipe and apply one frozen rule edit.

The repository P1 scores remain the baseline. Revised scores use only the
same-run edit delta after the original two-rule matrix has been audited.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
METHOD = "p1_jigsaw_kaggle_context_newline_two_rules_stored_plus_same_run_delta"


def sha(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revised-rules", type=Path, required=True)
    parser.add_argument("--rule-id", required=True)
    parser.add_argument("--texts", type=Path, default=ROOT / "data/processed/jigsaw_texts.csv")
    parser.add_argument("--splits", type=Path, default=ROOT / "data/processed/splits.csv")
    parser.add_argument("--rules", type=Path, default=ROOT / "data/processed/jigsaw_rules.csv")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists() or args.summary.exists():
        parser.error("Output exists")

    # The processed snapshots and repository shared_inputs match the teammate's
    # Kaggle inputs. Replay validation prevents use of a divergent local copy.
    text_path, split_path, rule_path = args.texts, args.splits, args.rules
    stored_path = ROOT / "data/processed/jigsaw_similarity.csv"
    texts = pd.read_csv(text_path)
    splits = pd.read_csv(split_path)
    rules = pd.read_csv(rule_path)
    revised_rules = pd.read_csv(args.revised_rules)
    jigsaw = texts.drop(columns=["split"]).merge(
        splits[["text_id", "source", "split"]], left_on=["id", "source"],
        right_on=["text_id", "source"], how="inner", validate="one_to_one"
    )
    rules = rules[rules["id"].isin(jigsaw["gold_rule_id"].unique())].copy()
    if len(jigsaw) != 2029 or len(rules) != 2 or args.rule_id not in set(rules["id"]):
        raise ValueError("Unexpected Jigsaw input or selected rule")
    revised_text = revised_rules.loc[revised_rules["id"] == args.rule_id, "rule_text"]
    if len(revised_text) != 1:
        raise ValueError("Frozen revised rule is missing or duplicated")
    original_rule = rules.loc[rules["id"] == args.rule_id, "rule_text"].item()
    frozen = json.loads((ROOT / "shared_outputs/p4/dev_frozen_configuration.json").read_text(encoding="utf-8"))
    edit = next(item for item in frozen["selected_rule_edits"] if item["rule_id"] == args.rule_id)
    if edit["original_rule"] != original_rule or edit["revised_rule"] != revised_text.item():
        raise ValueError("Rule text differs from dev-frozen selection")

    from sentence_transformers import SentenceTransformer

    sentences = (jigsaw["context"].fillna("").astype(str) + "\n" +
                 jigsaw["raw_text"].fillna("").astype(str)).tolist()
    encoder = SentenceTransformer("sentence-transformers/all-roberta-large-v1", device="cuda")
    text_vectors = encoder.encode(sentences, batch_size=64, show_progress_bar=False,
                                  normalize_embeddings=True, convert_to_numpy=True)
    old_vectors = encoder.encode(rules["rule_text"].tolist(), batch_size=32,
                                 show_progress_bar=False, normalize_embeddings=True,
                                 convert_to_numpy=True)
    new_texts = [revised_text.item() if rule_id == args.rule_id else rule_text
                 for rule_id, rule_text in zip(rules["id"], rules["rule_text"])]
    new_vectors = encoder.encode(new_texts, batch_size=32, show_progress_bar=False,
                                 normalize_embeddings=True, convert_to_numpy=True)
    original = text_vectors @ old_vectors.T
    revised = text_vectors @ new_vectors.T
    if not np.isfinite(original).all() or not np.isfinite(revised).all():
        raise ValueError("Nonfinite Jigsaw similarity")

    text_index = {text_id: i for i, text_id in enumerate(jigsaw["text_id"])}
    rule_index = {rule_id: i for i, rule_id in enumerate(rules["id"])}
    with stored_path.open(encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        fields = reader.fieldnames
        stored_rows = list(reader)
    seen = set()
    distances = []
    target_distances = []
    for row in stored_rows:
        key = (row["text_id"], row["rule_id"])
        if key in seen:
            raise ValueError(f"Duplicate stored similarity pair: {key}")
        seen.add(key)
        i, j = text_index[key[0]], rule_index[key[1]]
        distance = abs(float(row["similarity"]) - float(original[i, j]))
        distances.append(distance)
        if row["rule_id"] == args.rule_id:
            target_distances.append(distance)
    if len(seen) != len(jigsaw) * len(rules) or len(target_distances) != len(jigsaw):
        raise ValueError("Incomplete stored Jigsaw matrix")
    if float(np.max(distances)) >= 0.01:
        raise ValueError("Input snapshot does not reproduce stored P1 Jigsaw scores")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as destination:
        writer = csv.DictWriter(destination, fieldnames=fields)
        writer.writeheader()
        for row in stored_rows:
            i, j = text_index[row["text_id"]], rule_index[row["rule_id"]]
            if row["rule_id"] == args.rule_id:
                value = float(row["similarity"]) + float(revised[i, j] - original[i, j])
                if not math.isfinite(value) or not -1.01 <= value <= 1.01:
                    raise ValueError("Invalid revised similarity")
                row["similarity"] = str(value)
            writer.writerow(row)
    summary = {
        "method": METHOD,
        "source": "jigsaw",
        "model": "sentence-transformers/all-roberta-large-v1",
        "model_revision": "unavailable_not_pinned_in_p1_notebook",
        "max_seq_length": encoder.max_seq_length,
        "text_batch_size": 64,
        "rule_batch_size": 32,
        "pairs": len(seen),
        "edited_rule_ids": [args.rule_id],
        "replay_mean_abs_vs_stored": float(np.mean(distances)),
        "replay_max_abs_vs_stored": float(np.max(distances)),
        "replay_pairs_abs_diff_above_0_01": int(np.sum(np.asarray(distances) > 0.01)),
        "target_replay_mean_abs_vs_stored": float(np.mean(target_distances)),
        "input_sha256": {str(path.resolve().relative_to(ROOT)).replace("\\", "/"): sha(path)
                         for path in (text_path, split_path, rule_path, stored_path, args.revised_rules)},
        "output_sha256": sha(args.output),
    }
    args.summary.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
