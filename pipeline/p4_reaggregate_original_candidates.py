"""Reaggregate P4 scores using P2's original candidate-level B defaults.

The original candidate CSV must first reproduce every stored P2 text-level
maximum. This prevents P4 from treating a different inference run as the
unchanged part of a rule-edit experiment.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
FIELDS = (
    "text_id", "source", "split", "model_name", "condition", "rule_id",
    "violation_prob", "human_label", "baseline_violation_prob",
    "baseline_rule_id", "threshold", "revision_id",
)


def read(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def probability(row: dict[str, str], path: Path) -> float:
    try:
        result = float(row["violation_prob"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError(f"Invalid probability in {path}: {row!r}") from exc
    if not math.isfinite(result) or not 0 <= result <= 1:
        raise ValueError(f"Probability outside [0, 1] in {path}: {row!r}")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--split", choices=("dev", "test"), default="dev")
    parser.add_argument("--final-test", action="store_true",
                        help="Unlock test aggregation only after dev configuration is frozen")
    parser.add_argument("--original-candidates", type=Path, required=True)
    parser.add_argument("--revised-probs", type=Path, action="append", required=True)
    parser.add_argument("--rule-id", action="append", required=True)
    parser.add_argument("--excluded-text-ids", type=Path)
    parser.add_argument("--revision-id", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    parser.add_argument("--tolerance", type=float, default=1e-5)
    args = parser.parse_args()
    if args.split == "test":
        if not args.final_test:
            parser.error("test requires --final-test")
        frozen = ROOT / "shared_outputs/p4/dev_frozen_configuration.json"
        if not frozen.exists() or json.loads(frozen.read_text(encoding="utf-8"))["selection_split"] != "dev":
            parser.error("dev-selected P4 configuration must be frozen before test")
    elif args.final_test:
        parser.error("--final-test is valid only with --split test")
    if args.output.exists() or args.summary.exists():
        parser.error("Output already exists")
    if not 0 <= args.tolerance <= 0.01:
        parser.error("--tolerance must be between 0 and 0.01")
    targets = set(args.rule_id)
    excluded = (
        {row["text_id"] for row in read(args.excluded_text_ids)}
        if args.excluded_text_ids else set()
    )
    baseline_rows = [
        row for row in read(ROOT / "shared_outputs/p2/judgments.csv")
        if row["source"] == args.source and row["split"] == args.split
        and row["model_name"] == "team_shieldgemma_2b"
        and row["condition"] == "default" and row["text_id"] not in excluded
    ]
    baseline = {row["text_id"]: row for row in baseline_rows}
    if len(baseline) != len(baseline_rows):
        raise ValueError("Duplicate P2 text IDs")
    eligible = defaultdict(list)
    all_pairs = set()
    candidate_path = ROOT / f"shared_outputs/p4/experiments/repo_{args.source}{'_test' if args.split == 'test' else ''}_candidates.csv"
    for row in read(candidate_path):
        if row["source"] != args.source or row["split"] != args.split:
            continue
        if row["text_id"] not in baseline:
            continue
        key = (row["text_id"], row["rule_id"])
        if key in all_pairs:
            raise ValueError(f"Duplicate P1 candidate: {key}")
        all_pairs.add(key)
        if row["bfs_passed"] == "true" or row["is_fallback"] == "true":
            eligible[row["text_id"]].append(row)
    if set(eligible) != set(baseline):
        raise ValueError("P1 eligible candidates and P2 baseline differ")
    original = {}
    original_rows = 0
    for row in read(args.original_candidates):
        if row["source"] != args.source or row["split"] != args.split:
            continue
        if row["text_id"] not in baseline:
            continue
        if row.get("model_name") and row["model_name"] != "team_shieldgemma_2b":
            raise ValueError(f"Wrong original model: {row['model_name']}")
        if row.get("condition") and row["condition"] != "default":
            raise ValueError(f"Wrong original condition: {row['condition']}")
        key = (row["text_id"], row["rule_id"])
        if key not in all_pairs or key in original:
            raise ValueError(f"Unexpected or duplicate original candidate: {key}")
        if row.get("human_label") and row["human_label"] != baseline[row["text_id"]]["human_label"]:
            raise ValueError(f"Human label mismatch: {key}")
        original[key] = probability(row, args.original_candidates)
        original_rows += 1
    required = {(text_id, row["rule_id"]) for text_id, rows in eligible.items() for row in rows}
    missing = required - original.keys()
    if missing:
        raise ValueError(f"Missing {len(missing)} eligible original candidates; sample: {sorted(missing)[:3]}")
    revised = {}
    for revised_path in args.revised_probs:
        for row in read(revised_path):
            if row["source"] != args.source or row["split"] != args.split:
                raise ValueError("Revised scores must be from the requested source and split")
            if row.get("model_name") and row["model_name"] != "team_shieldgemma_2b":
                raise ValueError("Revised scores must use the team model")
            if row.get("condition") and row["condition"] != "default":
                raise ValueError("Revised scores must be default candidates")
            if row["rule_id"] not in targets:
                continue
            key = (row["text_id"], row["rule_id"])
            if key in revised or key not in required:
                raise ValueError(f"Unexpected or duplicate revised score: {key}")
            revised[key] = probability(row, revised_path)
    needed_edits = {key for key in required if key[1] in targets}
    if set(revised) != needed_edits:
        missing = needed_edits - revised.keys()
        raise ValueError(f"Revised scores incomplete: {len(missing)} missing; sample: {sorted(missing)[:3]}")

    # Validate the original candidate file before using any revised scores.
    mismatches = []
    for text_id, rows in eligible.items():
        old = baseline[text_id]
        winner = max(rows, key=lambda row: (
            original[(text_id, row["rule_id"])], -int(row["candidate_rank"])
        ))
        stored = float(old["violation_prob"])
        replay = original[(text_id, winner["rule_id"])]
        if winner["rule_id"] != old["rule_id"] or abs(replay - stored) > args.tolerance:
            mismatches.append({"text_id": text_id, "stored_rule_id": old["rule_id"],
                               "replayed_rule_id": winner["rule_id"],
                               "stored_prob": stored, "replayed_prob": replay})
    if mismatches:
        raise ValueError(
            f"Original candidates fail to reproduce P2 for {len(mismatches)} texts; "
            f"sample: {mismatches[:3]}"
        )

    output = []
    changed = 0
    for text_id, rows in sorted(eligible.items()):
        old = baseline[text_id]
        winner = max(rows, key=lambda row: (
            revised.get((text_id, row["rule_id"]), original[(text_id, row["rule_id"])]),
            -int(row["candidate_rank"]),
        ))
        key = (text_id, winner["rule_id"])
        new_prob = revised.get(key, original[key])
        changed += abs(new_prob - float(old["violation_prob"])) > args.tolerance
        output.append({
            "text_id": text_id, "source": args.source, "split": args.split,
            "model_name": "team_shieldgemma_2b", "condition": "default",
            "rule_id": winner["rule_id"], "violation_prob": new_prob,
            "human_label": old["human_label"],
            "baseline_violation_prob": old["violation_prob"],
            "baseline_rule_id": old["rule_id"], "threshold": old["threshold"],
            "revision_id": args.revision_id,
        })
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(output)
    summary = {
        "source": args.source, "split": args.split, "revision_id": args.revision_id,
        "texts": len(output), "original_rows_used": original_rows,
        "eligible_original_candidates": len(required),
        "revised_candidates": len(revised), "changed_probabilities": changed,
        "excluded_texts": len(excluded), "p2_replay_mismatches": 0,
        "replay_tolerance": args.tolerance,
    }
    args.summary.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
