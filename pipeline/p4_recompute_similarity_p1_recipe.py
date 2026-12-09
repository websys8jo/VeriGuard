"""Recompute DNA edit deltas with the P1 teammate's exact Kaggle embedding recipe.

The stored P1 matrix remains the baseline. Only selected rule columns receive
same-run (revised minus replayed original) deltas after a full replay audit.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1]


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def sha(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--proposals", type=Path, required=True)
    parser.add_argument("--rule-id", action="append", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    parser.add_argument("--batch-size", type=int, default=16)
    args = parser.parse_args()
    if args.output.exists() or args.summary.exists():
        parser.error("Output exists")
    if args.batch_size != 16:
        parser.error("P1 text batch size was 16")
    shared = ROOT / "shared_inputs/rule_similarity"
    text_path = shared / "dna_texts.csv"
    rule_path = shared / "dna_rules.csv"
    stored_path = ROOT / "data/processed/dna_similarity.csv"
    texts = list(read(text_path))
    rules = list(read(rule_path))
    proposals = {item["rule_id"]: item for item in json.loads(args.proposals.read_text(encoding="utf-8"))}
    targets = set(args.rule_id)
    if len(texts) != 5634 or len(rules) != 78 or len(targets) != len(args.rule_id):
        parser.error("Unexpected DNA corpus or duplicate selected rule")
    text_index = {row["id"]: i for i, row in enumerate(texts)}
    rule_index = {row["id"]: i for i, row in enumerate(rules)}
    if not targets <= proposals.keys() or not targets <= rule_index.keys():
        parser.error("Selected rule is missing")

    from sentence_transformers import SentenceTransformer

    model = SentenceTransformer("sentence-transformers/all-roberta-large-v1", device="cuda")
    sentences = [f"Context: {row['context']}\nText: {row['raw_text']}"
                 if row["context"].strip() else row["raw_text"] for row in texts]
    text_vectors = model.encode(sentences, batch_size=16, normalize_embeddings=True,
                                show_progress_bar=False)
    original_rule_vectors = model.encode([row["rule_text"] for row in rules],
                                         normalize_embeddings=True, show_progress_bar=False)
    revised_rules = [proposals[row["id"]]["revised_rule"] if row["id"] in targets
                     else row["rule_text"] for row in rules]
    revised_rule_vectors = model.encode(revised_rules, normalize_embeddings=True,
                                        show_progress_bar=False)
    replay = (text_vectors @ original_rule_vectors.T).clip(-1, 1)
    revised = (text_vectors @ revised_rule_vectors.T).clip(-1, 1)
    if not np.isfinite(replay).all() or not np.isfinite(revised).all():
        raise ValueError("Non-finite embedding similarity")

    replay_abs_sum = 0.0
    replay_abs_max = 0.0
    replay_above_001 = 0
    target_stats = {rule_id: {"abs_sum": 0.0, "max": 0.0, "n": 0}
                    for rule_id in targets}
    n = 0
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with stored_path.open(encoding="utf-8-sig", newline="") as source, args.output.open(
        "w", encoding="utf-8-sig", newline=""
    ) as destination:
        reader = csv.DictReader(source)
        fields = list(reader.fieldnames or [])
        writer = csv.DictWriter(destination, fieldnames=fields)
        writer.writeheader()
        for row in reader:
            i = text_index[row["text_id"]]
            j = rule_index[row["rule_id"]]
            stored = float(row["similarity"])
            distance = abs(stored - float(replay[i, j]))
            replay_abs_sum += distance
            replay_abs_max = max(replay_abs_max, distance)
            replay_above_001 += distance > 0.01
            if row["rule_id"] in targets:
                stat = target_stats[row["rule_id"]]
                stat["abs_sum"] += distance
                stat["max"] = max(stat["max"], distance)
                stat["n"] += 1
                anchored = stored + float(revised[i, j] - replay[i, j])
                if not math.isfinite(anchored) or not -1.01 <= anchored <= 1.01:
                    raise ValueError("Invalid anchored score")
                row["similarity"] = str(anchored)
            writer.writerow(row)
            n += 1
    if n != len(texts) * len(rules) or any(stat["n"] != len(texts) for stat in target_stats.values()):
        raise ValueError("Incomplete P1 replay matrix")
    summary = {
        "method": "p1_kaggle_recipe_full_rule_batch_stored_plus_same_run_delta",
        "source": "dna", "model": "sentence-transformers/all-roberta-large-v1",
        "model_revision": "unavailable_not_pinned_in_p1_notebook",
        "max_seq_length": model.max_seq_length,
        "text_batch_size": 16, "rule_batch_size": "default_32_all_78_rules",
        "pairs": n, "edited_rule_ids": sorted(targets),
        "replay_mean_abs_vs_stored": replay_abs_sum / n,
        "replay_max_abs_vs_stored": replay_abs_max,
        "replay_pairs_abs_diff_above_0_01": replay_above_001,
        "target_replay": {key: {"mean_abs": value["abs_sum"] / value["n"],
                                 "max_abs": value["max"]}
                          for key, value in target_stats.items()},
        "input_sha256": {str(path.resolve().relative_to(ROOT)).replace("\\", "/"): sha(path)
                         for path in (text_path, rule_path, stored_path, args.proposals)},
        "output_sha256": sha(args.output),
    }
    args.summary.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
