"""Select frozen Jigsaw B scores and GPU jobs for a revised P1 search.

The unchanged legal-rule probabilities are already in the P2 top-two candidate
file. Only a newly eligible edited advertising rule needs an additional score.
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def write(path: Path, fields: list[str], rows: list[dict]):
    if path.exists():
        raise ValueError(f"Output exists: {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def eligible(row: dict) -> bool:
    return row["bfs_passed"] == "true" or row["is_fallback"] == "true"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=("dev", "test"), required=True)
    parser.add_argument("--old-candidates", type=Path, required=True)
    parser.add_argument("--new-candidates", type=Path, required=True)
    parser.add_argument("--original-probs", type=Path, required=True)
    parser.add_argument("--edited-probs", type=Path, required=True)
    parser.add_argument("--output-prefix", type=Path, required=True)
    args = parser.parse_args()
    target = "jigsaw_minor_677797f76c2c"
    cohort = {row["text_id"] for row in read(ROOT / "shared_outputs/p2/judgments.csv")
              if row["source"] == "jigsaw" and row["split"] == args.split
              and row["model_name"] == "team_shieldgemma_2b" and row["condition"] == "default"}
    old = {(row["text_id"], row["rule_id"]): row for row in read(args.old_candidates)
           if row["text_id"] in cohort}
    new = {(row["text_id"], row["rule_id"]): row for row in read(args.new_candidates)
           if row["text_id"] in cohort}
    expected = {(text_id, rule_id) for text_id in cohort for rule_id in
                (target, "jigsaw_minor_560931914f54")}
    if old.keys() != expected or new.keys() != expected:
        raise ValueError("Top-two Jigsaw candidate coverage differs")
    original = {(row["text_id"], row["rule_id"]): row for row in read(args.original_probs)
                if row["text_id"] in cohort}
    if original.keys() != expected:
        raise ValueError("Original P2 candidate probability coverage differs")
    edited = {(row["text_id"], row["rule_id"]): row for row in read(args.edited_probs)
              if row["text_id"] in cohort and row["rule_id"] == target}
    old_target = {key for key, row in old.items() if key[1] == target and eligible(row)}
    new_target = {key for key, row in new.items() if key[1] == target and eligible(row)}
    if not old_target <= edited.keys():
        raise ValueError(f"Missing {len(old_target-edited.keys())} old-eligible revised scores")
    new_target_jobs = sorted(new_target - old_target)
    reused_new = [edited[key] for key in new_target_jobs if key in edited]
    missing = [new[key] for key in new_target_jobs if key not in edited]
    old_edited = [edited[key] for key in sorted(old_target)]
    score_fields = list(next(iter(original.values())))
    job_fields = list(next(iter(new.values())))
    prefix = args.output_prefix
    write(Path(f"{prefix}_old_edited_probs.csv"), score_fields, old_edited)
    write(Path(f"{prefix}_new_reused_probs.csv"), score_fields, reused_new)
    write(Path(f"{prefix}_missing_jobs.csv"), job_fields, missing)
    summary = {"source": "jigsaw", "split": args.split, "texts": len(cohort),
               "old_eligible_edited_pairs": len(old_target),
               "new_eligible_edited_pairs": len(new_target_jobs),
               "new_eligible_edited_reused": len(reused_new),
               "gpu_jobs": len(missing),
               "unchanged_newly_eligible_pairs": sum(
                   key[1] != target and eligible(row) and not eligible(old[key])
                   for key, row in new.items()),
               "test_metrics_evaluated": False}
    summary_path = Path(f"{prefix}_summary.json")
    if summary_path.exists():
        raise ValueError(f"Output exists: {summary_path}")
    summary_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
