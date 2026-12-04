"""Reuse stored P2 test candidate scores and frozen P4 edited scores where possible."""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
P4 = ROOT / "shared_outputs/p4"
FIELDS = ("text_id", "source", "split", "model_name", "condition", "rule_id",
          "violation_prob", "model_output", "human_label")


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def write(path: Path, fields: list[str], rows: list[dict]):
    if path.exists():
        raise ValueError(f"Output exists: {path}")
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--original", type=Path, required=True)
    parser.add_argument("--edited", type=Path, required=True)
    parser.add_argument("--new-jobs", type=Path, required=True)
    parser.add_argument("--output-prefix", type=Path, required=True)
    args = parser.parse_args()
    frozen = json.loads((P4 / "dev_frozen_configuration.json").read_text(encoding="utf-8"))
    if frozen["selection_split"] != "dev":
        raise ValueError("P4 dev settings are not frozen")
    targets = {item["rule_id"] for item in frozen["selected_rule_edits"]
               if item["source"] == "dna"}
    original = {(row["text_id"], row["rule_id"]): row for row in read(args.original)}
    edited = {(row["text_id"], row["rule_id"]): row for row in read(args.edited)}
    if len(original) != 5850 or len(edited) != 639:
        raise ValueError("Unexpected P2/P4 test candidate coverage")
    jobs = list(read(args.new_jobs))
    reused = []
    missing = []
    for job in jobs:
        if job["source"] != "dna" or job["split"] != "test":
            raise ValueError("Wrong test job metadata")
        key = (job["text_id"], job["rule_id"])
        if key[1] in targets:
            if key in edited:
                reused.append(edited[key])
            else:
                missing.append(job)
        elif key in original:
            reused.append(original[key])
        else:
            missing.append(job)
    prefix = args.output_prefix
    write(Path(f"{prefix}_reused_probs.csv"), list(FIELDS), reused)
    write(Path(f"{prefix}_missing_jobs.csv"), list(jobs[0]) if jobs else [], missing)
    report = {"source": "dna", "split": "test", "new_eligible_jobs": len(jobs),
              "reused_from_p2_or_frozen_p4": len(reused), "missing_gpu_jobs": len(missing),
              "test_metrics_evaluated": False}
    summary = Path(f"{prefix}_summary.json")
    if summary.exists():
        raise ValueError(f"Output exists: {summary}")
    summary.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
