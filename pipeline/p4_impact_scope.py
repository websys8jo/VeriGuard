"""Scope P4 rule edits using frozen P1 candidates and P2 final judgments."""

from __future__ import annotations

import csv
import json
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "shared_outputs/p4/experiments/repo_impact_scope.json"


def rows(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    proposals = json.loads((ROOT / "shared_outputs/p4/revision_proposals.json").read_text(encoding="utf-8"))
    target_ids = defaultdict(set)
    for proposal in proposals:
        target_ids[proposal["source"]].add(proposal["rule_id"])
    final = {
        (row["source"], row["text_id"]): row
        for row in rows(ROOT / "shared_outputs/p2/judgments.csv")
        if row["model_name"] == "team_shieldgemma_2b" and row["condition"] == "default"
    }
    excluded = {row["text_id"] for row in rows(
        ROOT / "shared_outputs/p4/reference_inputs/b_example_dev_ids.csv")}
    summary = []
    for source, rule_ids in sorted(target_ids.items()):
        candidates = list(rows(ROOT / f"shared_outputs/p4/experiments/repo_{source}_candidates.csv"))
        for rule_id in sorted(rule_ids):
            for split in ("dev", "test"):
                touched = {row["text_id"] for row in candidates
                           if row["rule_id"] == rule_id and row["split"] == split}
                touched -= excluded
                missing = touched - {text for src, text in final if src == source}
                if missing:
                    raise ValueError(f"Missing P2 final rows for {source}: {len(missing)}")
                winner = {text for text in touched if final[(source, text)]["rule_id"] == rule_id}
                summary.append({
                    "source": source, "rule_id": rule_id, "split": split,
                    "candidate_texts": len(touched), "baseline_winner_texts": len(winner),
                })
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
