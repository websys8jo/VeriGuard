"""Copy canonical source rules and replace only the proposed rule sentences."""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--proposals", type=Path, required=True)
    parser.add_argument("--rule-id", action="append",
                        help="Use only these proposed rules; default is all rules for the source")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists():
        parser.error(f"Output exists: {args.output}")
    proposals = json.loads(args.proposals.read_text(encoding="utf-8"))
    available = {item["rule_id"]: item["revised_rule"]
                 for item in proposals if item["source"] == args.source}
    selected = set(args.rule_id or available)
    if not selected <= available.keys():
        parser.error("Selected rule ID is not in proposals for this source")
    replacements = {rule_id: available[rule_id] for rule_id in selected}
    if not replacements:
        parser.error("No proposals for this source")
    with (ROOT / f"data/processed/{args.source}_rules.csv").open(
        encoding="utf-8-sig", newline=""
    ) as handle:
        rows = list(csv.DictReader(handle))
    if not replacements.keys() <= {row["id"] for row in rows}:
        raise ValueError("Proposed rule ID missing from canonical rules")
    for row in rows:
        if row["id"] in replacements:
            row["rule_text"] = replacements[row["id"]]
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print(f"{args.output}: revised {len(replacements)} {args.source} rules")


if __name__ == "__main__":
    main()
