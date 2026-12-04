"""Build P4 top-five leaf policies and BFS/tau flags from a similarity CSV.

Use the same rule IDs and hierarchy as P1. This script performs no model
inference and never uses gold_rule_id or human_label for rule selection.
"""

from __future__ import annotations

import argparse
import csv
import math
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_TAU = 0.02
FIELDS = ("text_id", "source", "split", "rule_id", "candidate_rank",
          "similarity", "tau", "bfs_passed", "is_fallback")


def rows(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def dna_leaf_survivors(scores: dict[str, float], rules: list[dict], tau: float) -> set[str]:
    children = defaultdict(list)
    for rule in rules:
        children[rule["parent_id"]].append(rule)
    frontier = children[""]
    while frontier:
        scored = sorted(frontier, key=lambda rule: (-scores[rule["id"]], rule["id"]))
        survivors = [rule for rule in scored if scores[rule["id"]] >= tau]
        if not survivors:
            return set()
        next_frontier = [child for rule in survivors for child in children[rule["id"]]]
        if not next_frontier:
            return {rule["id"] for rule in survivors if rule["level"] == "minor"}
        frontier = next_frontier
    return set()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, choices=("dna", "jigsaw"))
    parser.add_argument("--similarity", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--tau", type=float, default=DEFAULT_TAU)
    parser.add_argument("--split", choices=("dev", "test"),
                        help="Process only one split; omit to keep existing all-split behavior")
    args = parser.parse_args()
    if not math.isfinite(args.tau) or args.tau < 0:
        parser.error("tau must be finite and nonnegative")
    if args.output.exists():
        parser.error(f"Output exists: {args.output}")

    texts = [row for row in rows(ROOT / "data" / "processed" / f"{args.source}_texts.csv")
             if args.split is None or row["split"] == args.split]
    rules = list(rows(ROOT / "data" / "processed" / f"{args.source}_rules.csv"))
    splits = {
        row["text_id"]: row["split"] for row in rows(ROOT / "data" / "processed" / "splits.csv")
        if row["source"] == args.source
    }
    by_text = defaultdict(dict)
    rule_ids = {rule["id"] for rule in rules if args.source == "dna" or rule["level"] == "minor"}
    leaf_ids = {rule["id"] for rule in rules if rule["level"] == "minor"}
    expected_ids = {row["id"] for row in texts}
    for row in rows(args.similarity):
        rule_id = row["rule_id"]
        if rule_id not in rule_ids:
            continue
        text_id = row["text_id"]
        if args.split is not None and text_id not in expected_ids:
            continue
        if rule_id in by_text[text_id]:
            raise ValueError(f"Duplicate similarity pair: {text_id}, {rule_id}")
        score = float(row["similarity"])
        if not math.isfinite(score):
            raise ValueError(f"Invalid similarity: {text_id}, {rule_id}")
        by_text[text_id][rule_id] = score
    if set(by_text) != expected_ids:
        raise ValueError(f"Similarity text IDs differ: missing={len(expected_ids-set(by_text))}, extra={len(set(by_text)-expected_ids)}")

    output_rows = []
    fallback_n = 0
    for text in texts:
        text_id = text["id"]
        if text_id not in splits or text["split"] != splits[text_id]:
            raise ValueError(f"Split mismatch for {text_id}")
        scores = by_text[text_id]
        if set(scores) != rule_ids:
            raise ValueError(f"Incomplete similarity rules for {text_id}")
        top_five = sorted(leaf_ids, key=lambda rule_id: (-scores[rule_id], rule_id))[:5]
        passed_ids = (
            dna_leaf_survivors(scores, rules, args.tau)
            if args.source == "dna"
            else {rule_id for rule_id in leaf_ids if scores[rule_id] >= args.tau}
        )
        selected = passed_ids.intersection(top_five)
        fallback = not selected
        fallback_n += fallback
        for rank, rule_id in enumerate(top_five, 1):
            output_rows.append({
                "text_id": text_id, "source": args.source, "split": splits[text_id],
                "rule_id": rule_id, "candidate_rank": rank,
                "similarity": scores[rule_id], "tau": args.tau,
                "bfs_passed": str(rule_id in selected).lower(),
                "is_fallback": str(fallback and rank == 1).lower(),
            })

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(output_rows)
    print(f"{args.output}: {len(texts)} texts, {len(output_rows)} candidates, {fallback_n} fallbacks")


if __name__ == "__main__":
    main()
