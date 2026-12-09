"""Aggregate P4 candidate-level team probabilities into one default per text."""

from __future__ import annotations

import argparse
import csv
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
FIELDS = ("text_id", "source", "split", "model_name", "condition", "rule_id",
          "selected_rule_id", "violation_prob", "human_label", "selection_type",
          "candidate_count")


def read_rows(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--split", choices=("dev", "test"), required=True)
    parser.add_argument("--candidates", type=Path, required=True)
    parser.add_argument("--candidate-judgments", type=Path, required=True)
    parser.add_argument("--excluded-example-ids", type=Path,
                        default=ROOT / "shared_outputs/p4/reference_inputs/b_example_dev_ids.csv")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists():
        parser.error(f"Output exists: {args.output}")
    excluded = (
        {row["text_id"] for row in read_rows(args.excluded_example_ids)
         if row["source"] == args.source}
        if args.split == "dev" else set()
    )
    candidates = [
        row for row in read_rows(args.candidates)
        if row["source"] == args.source and row["split"] == args.split
        and row["text_id"] not in excluded
    ]
    judgments = [
        row for row in read_rows(args.candidate_judgments)
        if row["source"] == args.source and row["split"] == args.split
    ]
    candidate_keys = {(row["text_id"], row["rule_id"]) for row in candidates}
    judgment_keys = {(row["text_id"], row["rule_id"]) for row in judgments}
    if (not candidates or len(candidate_keys) != len(candidates)
            or len(judgment_keys) != len(judgments) or candidate_keys != judgment_keys):
        raise ValueError("Candidate and judgment pairs must be complete and unique")
    judgments_by_key = {(row["text_id"], row["rule_id"]): row for row in judgments}
    by_text = defaultdict(list)
    for candidate in candidates:
        judgment = judgments_by_key[(candidate["text_id"], candidate["rule_id"])]
        if judgment["model_name"] != "team_shieldgemma_2b" or judgment["condition"] != "default":
            raise ValueError("Expected team ShieldGemma default candidate probabilities")
        candidate["violation_prob"] = float(judgment["violation_prob"])
        candidate["human_label"] = judgment["human_label"]
        by_text[candidate["text_id"]].append(candidate)
    output_rows = []
    for text_id, options in sorted(by_text.items()):
        labels = {row["human_label"] for row in options}
        if len(labels) != 1:
            raise ValueError(f"Candidate human labels disagree for {text_id}")
        passed = [row for row in options if row["bfs_passed"].lower() == "true"]
        fallback = [row for row in options if row["is_fallback"].lower() == "true"]
        if passed and fallback:
            raise ValueError(f"Both passed and fallback for {text_id}")
        if not passed and (len(fallback) != 1 or fallback[0]["candidate_rank"] != "1"):
            raise ValueError(f"Missing top-one fallback for {text_id}")
        selected = passed or fallback
        # Equal probabilities use the higher similarity rank deterministically.
        winner = max(selected, key=lambda row: (row["violation_prob"], -int(row["candidate_rank"])))
        output_rows.append({
            "text_id": text_id, "source": args.source, "split": args.split,
            "model_name": "team_shieldgemma_2b", "condition": "default",
            "rule_id": winner["rule_id"], "selected_rule_id": winner["rule_id"],
            "violation_prob": winner["violation_prob"],
            "human_label": next(iter(labels)),
            "selection_type": "bfs_max" if passed else "top1_fallback",
            "candidate_count": len(options),
        })
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(output_rows)
    print(f"{args.output}: {len(output_rows)} final default judgments")


if __name__ == "__main__":
    main()
