"""Combine targeted P4 policy scores with frozen repository P2 defaults.

Use the stored final probability for unaffected candidates. When an edited
rule was the original winner, use freshly scored unchanged alternatives.
The same input scores can evaluate each edit separately or all edits together.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
FIELDS = ("text_id", "source", "split", "model_name", "condition", "rule_id",
          "violation_prob", "human_label", "baseline_violation_prob",
          "baseline_rule_id", "threshold", "revision_id")


def read(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def probabilities(path: Path, source: str, split: str) -> dict[tuple[str, str], float]:
    result = {}
    for row in read(path):
        if (row["source"], row["split"], row["model_name"], row["condition"]) != (
            source, split, "team_shieldgemma_2b", "default"
        ):
            raise ValueError(f"Wrong model/source/split/condition in {path}")
        key = (row["text_id"], row["rule_id"])
        prob = float(row["violation_prob"])
        if key in result or not math.isfinite(prob) or not 0 <= prob <= 1:
            raise ValueError(f"Duplicate or invalid score: {path}, {key}")
        result[key] = prob
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--split", choices=("dev", "test"), default="dev")
    parser.add_argument("--revised-probs", type=Path, required=True)
    parser.add_argument("--alternative-probs", type=Path, required=True)
    parser.add_argument("--revision-id", required=True)
    parser.add_argument("--proposals", type=Path,
                        default=ROOT / "shared_outputs/p4/revision_proposals.json")
    parser.add_argument("--rule-id", action="append",
                        help="Evaluate only these edited rules; default is all proposals")
    parser.add_argument("--excluded-text-ids", type=Path,
                        help="Exclude the same audited text IDs from old and new cohorts")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--final-test", action="store_true")
    args = parser.parse_args()
    if args.split == "test" and not args.final_test:
        parser.error("test is locked until the dev decision is final; use --final-test")
    if args.output.exists():
        parser.error(f"Output exists: {args.output}")
    proposals = json.loads(args.proposals.read_text(encoding="utf-8"))
    all_targets = {item["rule_id"] for item in proposals if item["source"] == args.source}
    targets = set(args.rule_id or all_targets)
    if not targets or not targets <= all_targets:
        parser.error("Choose rule IDs from the revision proposals for this source")
    revised = probabilities(args.revised_probs, args.source, args.split)
    alternatives = probabilities(args.alternative_probs, args.source, args.split)
    overlength = ({row["text_id"] for row in read(args.excluded_text_ids)}
                  if args.excluded_text_ids is not None else set())
    baseline_rows = [row for row in read(ROOT / "shared_outputs/p2/judgments.csv")
                     if row["source"] == args.source and row["split"] == args.split
                     and row["model_name"] == "team_shieldgemma_2b"
                     and row["condition"] == "default" and row["text_id"] not in overlength]
    baseline = {row["text_id"]: row for row in baseline_rows}
    if len(baseline) != len(baseline_rows):
        raise ValueError("Duplicate P2 final text IDs")
    candidates = [row for row in read(ROOT / f"shared_outputs/p4/experiments/repo_{args.source}_candidates.csv")
                  if row["split"] == args.split]
    excluded = {row["text_id"] for row in read(
        ROOT / "shared_outputs/p4/reference_inputs/b_example_dev_ids.csv")}
    by_text = defaultdict(list)
    for row in candidates:
        if row["text_id"] in overlength or (args.split == "dev" and row["text_id"] in excluded):
            continue
        if row["bfs_passed"] == "true" or row["is_fallback"] == "true":
            by_text[row["text_id"]].append(row)
    if set(by_text) != set(baseline):
        raise ValueError(f"Candidate/P2 cohort differs: {len(by_text)} vs {len(baseline)}")
    used_revised = set()
    used_alternatives = set()
    output = []
    changed_probability = 0
    for text_id, old in sorted(baseline.items()):
        options = by_text[text_id]
        candidate_ids = {row["rule_id"] for row in options}
        original_winner = old["rule_id"]
        if original_winner not in candidate_ids:
            raise ValueError(f"P2 winner outside P1 eligible candidates: {text_id}")
        edited = [row for row in options if row["rule_id"] in targets]
        winner_rule = original_winner
        winner_prob = float(old["violation_prob"])
        if edited:
            scored = []
            if original_winner not in targets:
                scored.append((winner_prob, -next(int(row["candidate_rank"]) for row in options
                                               if row["rule_id"] == original_winner), original_winner))
                for row in edited:
                    key = (text_id, row["rule_id"])
                    if key not in revised:
                        raise ValueError(f"Missing revised score: {key}")
                    used_revised.add(key)
                    scored.append((revised[key], -int(row["candidate_rank"]), row["rule_id"]))
            else:
                for row in options:
                    key = (text_id, row["rule_id"])
                    if row["rule_id"] in targets:
                        if key not in revised:
                            raise ValueError(f"Missing revised score: {key}")
                        prob = revised[key]
                        used_revised.add(key)
                    elif row["rule_id"] == original_winner:
                        raise AssertionError("Original winner should be an edited rule")
                    else:
                        if key not in alternatives:
                            raise ValueError(f"Missing original alternative score: {key}")
                        prob = alternatives[key]
                        used_alternatives.add(key)
                    scored.append((prob, -int(row["candidate_rank"]), row["rule_id"]))
            winner_prob, _, winner_rule = max(scored)
        changed_probability += winner_prob != float(old["violation_prob"])
        output.append({
            "text_id": text_id, "source": args.source, "split": args.split,
            "model_name": "team_shieldgemma_2b", "condition": "default",
            "rule_id": winner_rule, "violation_prob": winner_prob,
            "human_label": old["human_label"],
            "baseline_violation_prob": old["violation_prob"],
            "baseline_rule_id": original_winner,
            "threshold": old["threshold"], "revision_id": args.revision_id,
        })
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(output)
    print(json.dumps({"source": args.source, "split": args.split,
                      "revision_id": args.revision_id, "target_rules": sorted(targets),
                      "texts": len(output), "excluded_overlength_texts": len(overlength),
                      "changed_probabilities": changed_probability,
                      "used_revised_scores": len(used_revised),
                      "used_original_alternatives": len(used_alternatives)}, indent=2))


if __name__ == "__main__":
    main()
