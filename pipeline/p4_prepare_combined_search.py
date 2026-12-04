"""Reuse single-rule DGX scores for a combined dev search scenario."""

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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--edited", nargs=2, action="append", metavar=("RULE_ID", "CSV"), required=True)
    parser.add_argument("--new", action="append", type=Path, required=True)
    parser.add_argument("--jobs", type=Path, required=True)
    parser.add_argument("--exclude", type=Path, required=True)
    parser.add_argument("--output-prefix", type=Path, required=True)
    args = parser.parse_args()
    prefix = args.output_prefix
    edited_path = Path(f"{prefix}_old_edited_probs.csv")
    new_path = Path(f"{prefix}_new_probs.csv")
    missing_path = Path(f"{prefix}_missing_jobs.csv")
    summary_path = Path(f"{prefix}_summary.json")
    if any(path.exists() for path in (edited_path, new_path, missing_path, summary_path)):
        parser.error("Output already exists")
    excluded = {row["text_id"] for row in read(args.exclude)}
    edited_rows = []
    for rule_id, file in args.edited:
        for row in read(Path(file)):
            if row["rule_id"] == rule_id and row["text_id"] not in excluded:
                edited_rows.append(row)
    new_scores = {}
    for file in args.new:
        for row in read(file):
            if row["text_id"] in excluded:
                continue
            key = (row["text_id"], row["rule_id"])
            if key in new_scores and abs(float(new_scores[key]["violation_prob"]) - float(row["violation_prob"])) > 1e-8:
                raise ValueError(f"Conflicting reused score for {key}")
            new_scores[key] = row
    wanted = [row for row in read(args.jobs) if row["text_id"] not in excluded]
    selected = []
    missing = []
    for row in wanted:
        key = (row["text_id"], row["rule_id"])
        if key in new_scores:
            selected.append(new_scores[key])
        else:
            missing.append(row)
    score_fields = list(edited_rows[0])
    write(edited_path, score_fields, edited_rows)
    write(new_path, score_fields, selected)
    job_fields = list(wanted[0]) if wanted else []
    write(missing_path, job_fields, missing)
    summary = {"source": "dna", "split": "dev", "status": "exploratory_only",
               "edited_old_eligible_scores": len(edited_rows),
               "new_eligible_jobs_after_exclusions": len(wanted),
               "new_eligible_scores_reused": len(selected), "missing_jobs": len(missing),
               "excluded_texts": len(excluded)}
    summary_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
