"""Apply only a same-run rule-edit similarity delta to stored P1 scores.

This is an exploratory search-change analysis. It preserves every stored P1
score except the edited rule and does not claim to reproduce the original
embedding run. A changed candidate still needs a team B judgment before P4
can report an integrated end-to-end effect.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import statistics
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def target_scores(path: Path, targets: set[str]) -> dict[tuple[str, str], float]:
    result = {}
    for row in read(path):
        if row["rule_id"] not in targets:
            continue
        key = (row["text_id"], row["rule_id"])
        value = float(row["similarity"])
        if key in result or not math.isfinite(value) or not -1.01 <= value <= 1.01:
            raise ValueError(f"Duplicate or invalid similarity in {path}: {key}")
        result[key] = value
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--rule-id", action="append", required=True)
    parser.add_argument("--same-run-original", type=Path, required=True)
    parser.add_argument("--same-run-revised", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists() or args.summary.exists():
        parser.error("Output already exists")
    targets = set(args.rule_id)
    if len(targets) != len(args.rule_id):
        parser.error("Duplicate --rule-id")
    rule_ids = {row["id"] for row in read(ROOT / f"data/processed/{args.source}_rules.csv")
                if row["level"] == "minor"}
    if not targets <= rule_ids:
        parser.error("Each edited ID must be a leaf rule in the stored source")
    n_texts = sum(1 for _ in read(ROOT / f"data/processed/{args.source}_texts.csv"))
    original = target_scores(args.same_run_original, targets)
    revised = target_scores(args.same_run_revised, targets)
    if original.keys() != revised.keys() or len(original) != n_texts * len(targets):
        raise ValueError("Same-run original/revised edited pairs are incomplete")
    repo_path = ROOT / f"data/processed/{args.source}_similarity.csv"
    with repo_path.open(encoding="utf-8-sig", newline="") as handle:
        fieldnames = list(csv.DictReader(handle).fieldnames or [])
    if not {"text_id", "rule_id", "similarity"} <= set(fieldnames):
        raise ValueError("Stored P1 similarity columns are missing")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    seen = set()
    deltas = []
    replay_diffs = []
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for row in read(repo_path):
            if row["rule_id"] in targets:
                key = (row["text_id"], row["rule_id"])
                if key not in original or key in seen:
                    raise ValueError(f"Missing or duplicate stored P1 pair: {key}")
                seen.add(key)
                stored = float(row["similarity"])
                delta = revised[key] - original[key]
                anchored = stored + delta
                if not math.isfinite(stored) or not -1.01 <= anchored <= 1.01:
                    raise ValueError(f"Invalid anchored score for {key}")
                row["similarity"] = str(anchored)
                deltas.append(delta)
                replay_diffs.append(original[key] - stored)
            writer.writerow(row)
    if seen != original.keys():
        raise ValueError(f"Stored P1 is missing {len(original.keys() - seen)} edited pairs")
    summary = {
        "method": "stored_p1_similarity_plus_same_run_rule_edit_delta",
        "status": "exploratory_search_change_not_final_p4_effect",
        "source": args.source, "edited_rule_ids": sorted(targets),
        "texts": n_texts, "edited_pairs": len(seen),
        "mean_abs_delta": statistics.mean(abs(x) for x in deltas),
        "max_abs_delta": max(abs(x) for x in deltas),
        "mean_abs_same_run_vs_stored_original": statistics.mean(abs(x) for x in replay_diffs),
        "max_abs_same_run_vs_stored_original": max(abs(x) for x in replay_diffs),
        "caution": "New candidate/BFS results require additional team B judgments; do not combine with old text-level P2 maxima as a final end-to-end metric.",
    }
    args.summary.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
