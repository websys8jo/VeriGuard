"""Select edited, eligible P1 test candidates after freezing P4 dev decisions."""

from __future__ import annotations

import csv
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
P4 = ROOT / "shared_outputs/p4"
EXPERIMENTS = P4 / "experiments"


def rows(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    config = json.loads((P4 / "dev_frozen_configuration.json").read_text(encoding="utf-8"))
    if config["selection_split"] != "dev" or config["test_evaluated"]:
        raise ValueError("P4 dev freeze state is invalid")
    result = []
    for source in ("dna", "jigsaw"):
        path = EXPERIMENTS / f"repo_{source}_test_candidates.csv"
        targets = {item["rule_id"] for item in config["selected_rule_edits"]
                   if item["source"] == source}
        candidates = list(rows(path))
        if any(row["source"] != source or row["split"] != "test" for row in candidates):
            raise ValueError(f"Wrong test source/split in {path}")
        selected = [row for row in candidates if row["rule_id"] in targets and
                    (row["bfs_passed"] == "true" or row["is_fallback"] == "true")]
        keys = {(row["text_id"], row["rule_id"]) for row in selected}
        if len(keys) != len(selected):
            raise ValueError("Duplicate edited test candidate")
        output = EXPERIMENTS / f"frozen_p4_{source}_test_edited_jobs.csv"
        if output.exists():
            raise ValueError(f"Output exists: {output}")
        with output.open("w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=list(candidates[0]))
            writer.writeheader()
            writer.writerows(selected)
        result.append({"source": source, "split": "test", "candidate_pairs": len(selected),
                       "affected_texts": len({row["text_id"] for row in selected}),
                       "test_metrics_evaluated": False, "output": str(output)})
    summary = EXPERIMENTS / "frozen_p4_test_edited_plan.json"
    if summary.exists():
        raise ValueError(f"Output exists: {summary}")
    summary.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
