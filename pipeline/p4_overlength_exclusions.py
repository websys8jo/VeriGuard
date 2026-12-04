"""Combine audited overlength candidate pairs into a text-level exclusion list."""

from __future__ import annotations

import argparse
import csv
from pathlib import Path


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audit", type=Path, action="append", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists():
        parser.error(f"Output exists: {args.output}")
    by_text = {}
    for path in args.audit:
        for row in read(path):
            text_id = row["text_id"]
            tokens = int(row["minimum_tokens_without_context"])
            previous = by_text.get(text_id)
            if previous is None or tokens > previous["max_minimum_tokens"]:
                by_text[text_id] = {
                    "text_id": text_id,
                    "reason": "exceeds_2048_without_context",
                    "max_minimum_tokens": tokens,
                }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=(
            "text_id", "reason", "max_minimum_tokens"))
        writer.writeheader()
        writer.writerows(sorted(by_text.values(), key=lambda row: row["text_id"]))
    print(f"{args.output}: {len(by_text)} excluded texts")


if __name__ == "__main__":
    main()
