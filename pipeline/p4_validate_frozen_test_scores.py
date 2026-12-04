"""Validate one-time P4 test candidate scoring without calculating test metrics."""

from __future__ import annotations

import csv
import hashlib
import json
import math
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
P4 = ROOT / "shared_outputs/p4"
EXP = P4 / "experiments"


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    frozen = json.loads((P4 / "dev_frozen_configuration.json").read_text(encoding="utf-8"))
    if frozen["test_evaluated"] or frozen["selection_split"] != "dev":
        raise ValueError("Unexpected freeze state")
    report = []
    for source in ("dna", "jigsaw"):
        jobs_path = EXP / f"frozen_p4_{source}_test_edited_jobs.csv"
        score_path = EXP / f"frozen_p4_{source}_test_edited_probs.csv"
        length_path = EXP / f"frozen_p4_{source}_test_overlength.csv"
        jobs = {(row["text_id"], row["rule_id"]) for row in read(jobs_path)}
        scores = list(read(score_path))
        scored = {(row["text_id"], row["rule_id"]) for row in scores}
        if len(jobs) != len(scores) or scored != jobs:
            raise ValueError(f"Missing or duplicate test candidate scores for {source}")
        for row in scores:
            if (row["source"], row["split"], row["model_name"], row["condition"]) != (
                source, "test", "team_shieldgemma_2b", "default"
            ):
                raise ValueError(f"Wrong test score metadata: {source}")
            score = float(row["violation_prob"])
            if not math.isfinite(score) or not 0 <= score <= 1:
                raise ValueError(f"Invalid test probability: {source}")
        if any(True for _ in read(length_path)):
            raise ValueError(f"Unexpected test overlength input: {source}")
        report.append({"source": source, "test_candidate_scores": len(scores),
                       "unique_texts": len({row["text_id"] for row in scores}),
                       "jobs_sha256": sha(jobs_path), "scores_sha256": sha(score_path),
                       "test_metrics_evaluated": False})
    output = EXP / "frozen_p4_test_scoring_validation.json"
    if output.exists():
        raise ValueError("Validation output exists")
    output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
