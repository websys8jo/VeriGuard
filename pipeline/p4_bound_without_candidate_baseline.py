"""Bound P4 verdict changes using only stored P2 maxima and new edited scores.

For a text whose original winner was edited, the unknown original alternative
maximum is between zero and the stored old maximum. This script reports which
new labels are determined without rerunning or trusting those alternatives.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--revised-probs", type=Path, required=True)
    parser.add_argument("--rule-id", action="append", required=True)
    parser.add_argument("--excluded-text-ids", type=Path)
    parser.add_argument("--output-prefix", type=Path, required=True)
    args = parser.parse_args()
    targets = set(args.rule_id)
    excluded = ({row["text_id"] for row in read(args.excluded_text_ids)}
                if args.excluded_text_ids else set())
    if Path(f"{args.output_prefix}_summary.json").exists():
        parser.error("Output exists")
    baseline = {
        row["text_id"]: row for row in read(ROOT / "shared_outputs/p2/judgments.csv")
        if row["source"] == args.source and row["split"] == "dev"
        and row["model_name"] == "team_shieldgemma_2b"
        and row["condition"] == "default" and row["text_id"] not in excluded
    }
    candidates = defaultdict(list)
    for row in read(ROOT / f"shared_outputs/p4/experiments/repo_{args.source}_candidates.csv"):
        if row["split"] == "dev" and row["text_id"] in baseline and (
            row["bfs_passed"] == "true" or row["is_fallback"] == "true"
        ):
            candidates[row["text_id"]].append(row)
    revised = {(row["text_id"], row["rule_id"]): float(row["violation_prob"])
               for row in read(args.revised_probs)}
    if set(candidates) != set(baseline):
        raise ValueError("Candidate and baseline cohort mismatch")
    output = []
    counts = Counter()
    for text_id, old in sorted(baseline.items()):
        rows = candidates[text_id]
        edits = [row for row in rows if row["rule_id"] in targets]
        old_prob = float(old["violation_prob"])
        threshold = float(old["threshold"])
        revised_probs = []
        for row in edits:
            key = (text_id, row["rule_id"])
            if key not in revised:
                raise ValueError(f"Missing edited score: {key}")
            revised_probs.append(revised[key])
        if not edits:
            low = high = old_prob
            status = "unaffected"
        elif old["rule_id"] not in targets:
            low = high = max([old_prob, *revised_probs])
            status = "exact_old_winner_unchanged"
        elif len(rows) == len(edits):
            low = high = max(revised_probs)
            status = "exact_all_candidates_edited"
        else:
            low = max(revised_probs)
            high = max(low, old_prob)
            status = "bounded_old_winner_edited"
        old_pred = old_prob >= threshold
        low_pred = low >= threshold
        high_pred = high >= threshold
        label = old["human_label"] == "violation"
        verdict = ("uncertain" if low_pred != high_pred else
                   "corrected" if old_pred != label and low_pred == label else
                   "new_error" if old_pred == label and low_pred != label else
                   "unchanged")
        counts[verdict] += 1
        counts[status] += 1
        output.append({"text_id": text_id, "source": args.source, "split": "dev",
                       "human_label": old["human_label"], "baseline_prob": old_prob,
                       "baseline_rule_id": old["rule_id"], "threshold": threshold,
                       "lower_new_prob": low, "upper_new_prob": high,
                       "lower_predicted_label": "violation" if low_pred else "normal",
                       "upper_predicted_label": "violation" if high_pred else "normal",
                       "certainty": status, "verdict_change": verdict})
    args.output_prefix.parent.mkdir(parents=True, exist_ok=True)
    csv_path = Path(f"{args.output_prefix}_cases.csv")
    with csv_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(output[0]))
        writer.writeheader()
        writer.writerows(output)
    summary = {"source": args.source, "target_rule_ids": sorted(targets),
               "n": len(output), "excluded": len(excluded), "counts": dict(counts)}
    Path(f"{args.output_prefix}_summary.json").write_text(
        json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
