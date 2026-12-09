"""Join P4 dev flips to P3 diagnoses and selected P2 rule IDs for review."""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
P4 = ROOT / "shared_outputs/p4"


def rows(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revision-id", required=True)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    args = parser.parse_args()
    flips_path = P4 / "comparisons" / f"{args.revision_id}_{args.source}_dev_flips.csv"
    revised_path = P4 / "experiments" / f"{args.revision_id}_final.csv"
    if not flips_path.exists() or not revised_path.exists():
        parser.error("Expected comparison and revised final files")
    flips = [row for row in rows(flips_path)
             if row["flip_status"] in ("corrected", "new_error")]
    revised = {row["text_id"]: row for row in rows(revised_path)}
    p3 = {row["text_id"]: row for row in rows(ROOT / "shared_outputs/p3/diagnosis_team_judge.csv")
          if row["source"] == args.source and row["split"] == "dev"}
    texts = {row["id"]: row for row in rows(ROOT / f"data/processed/{args.source}_texts.csv")
             if row["split"] == "dev"}
    output = []
    for flip in flips:
        text_id = flip["text_id"]
        if text_id not in revised or text_id not in texts:
            raise ValueError(f"Missing revised result or text: {text_id}")
        r = revised[text_id]
        diagnosis = p3.get(text_id, {})
        text = texts[text_id]
        output.append({
            **flip,
            "baseline_rule_id": r["baseline_rule_id"],
            "revised_rule_id": r["rule_id"],
            "p3_cause_code": diagnosis.get("cause_code", ""),
            "p3_cause_label": diagnosis.get("cause_label", ""),
            "p3_cause1_type": diagnosis.get("cause1_type", ""),
            "raw_text": text["raw_text"],
            "context": text.get("context", ""),
        })
    output.sort(key=lambda row: (row["flip_status"], row["text_id"]))
    output_path = P4 / "comparisons" / f"{args.revision_id}_{args.source}_dev_flip_review.csv"
    if output_path.exists():
        parser.error(f"Output already exists: {output_path}")
    with output_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(output[0]) if output else [])
        writer.writeheader()
        writer.writerows(output)
    counts = {status: dict(Counter(row["p3_cause_label"] or "no_p3_error"
                                   for row in output if row["flip_status"] == status))
              for status in ("corrected", "new_error")}
    print(json.dumps({"output": str(output_path), "flips": len(output),
                      "p3_causes": counts}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
