"""Combine independently anchored rule-edit similarity files without adding unrelated drift."""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def rows(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--variant", nargs=2, action="append", metavar=("RULE_ID", "FILE"), required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists() or args.summary.exists():
        parser.error("Output already exists")
    target_files = {rule_id: Path(file) for rule_id, file in args.variant}
    if len(target_files) != len(args.variant):
        parser.error("Duplicate rule ID")
    rules = {row["id"] for row in rows(ROOT / f"data/processed/{args.source}_rules.csv")
             if row["level"] == "minor"}
    if not target_files.keys() <= rules:
        parser.error("Each rule must be a leaf of source")
    repo = ROOT / f"data/processed/{args.source}_similarity.csv"
    original = {}
    with repo.open(encoding="utf-8-sig", newline="") as handle:
        fields = list(csv.DictReader(handle).fieldnames or [])
    for row in rows(repo):
        if row["rule_id"] in target_files:
            original[(row["text_id"], row["rule_id"])] = float(row["similarity"])
    replacements = {}
    for rule_id, path in target_files.items():
        seen = set()
        for row in rows(path):
            if row["rule_id"] != rule_id:
                continue
            key = (row["text_id"], rule_id)
            if key not in original or key in seen:
                raise ValueError(f"Unexpected or duplicate pair: {key}")
            replacements[key] = row["similarity"]
            seen.add(key)
        expected = {key for key in original if key[1] == rule_id}
        if seen != expected:
            raise ValueError(f"Missing {len(expected - seen)} edited pairs for {rule_id}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for row in rows(repo):
            key = (row["text_id"], row["rule_id"])
            if key in replacements:
                row["similarity"] = replacements[key]
            writer.writerow(row)
    summary = {"method": "combine_independent_anchored_deltas",
               "status": "exploratory_only", "source": args.source,
               "target_rules": sorted(target_files), "edited_pairs": len(replacements),
               "source_files": {key: str(value) for key, value in target_files.items()}}
    args.summary.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
