"""Plan dev-only P4 judgments using frozen repository P1/P2 results.

Only edited, eligible policy candidates need new scores. If an edited policy
won the original max, score its other eligible candidates with the unchanged
policy so the new maximum can be computed exactly.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "shared_outputs/p4/experiments"
FIELDS = ("text_id", "source", "split", "rule_id", "candidate_rank",
          "similarity", "tau", "bfs_passed", "is_fallback")


def read(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def write(path: Path, rows: list[dict[str, str]]) -> None:
    if path.exists():
        raise FileExistsError(path)
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)


def write_rules(path: Path, rows: list[dict[str, str]]) -> None:
    if path.exists():
        raise FileExistsError(path)
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def eligible(row: dict[str, str]) -> bool:
    return row["bfs_passed"] == "true" or row["is_fallback"] == "true"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--proposals", type=Path,
                        default=ROOT / "shared_outputs/p4/revision_proposals.json")
    parser.add_argument("--version", default="revision_v1")
    args = parser.parse_args()
    proposals = json.loads(args.proposals.read_text(encoding="utf-8"))
    targets = defaultdict(set)
    for proposal in proposals:
        targets[proposal["source"]].add(proposal["rule_id"])
    finals = {
        (row["source"], row["text_id"]): row
        for row in read(ROOT / "shared_outputs/p2/judgments.csv")
        if row["model_name"] == "team_shieldgemma_2b"
        and row["condition"] == "default" and row["split"] == "dev"
    }
    excluded = {row["text_id"] for row in read(
        ROOT / "shared_outputs/p4/reference_inputs/b_example_dev_ids.csv")}
    report = []
    OUT.mkdir(parents=True, exist_ok=True)
    for source, rule_ids in sorted(targets.items()):
        source_rules = read(ROOT / f"data/processed/{source}_rules.csv")
        revised_text = {proposal["rule_id"]: proposal["revised_rule"]
                        for proposal in proposals if proposal["source"] == source}
        if not rule_ids <= {row["id"] for row in source_rules}:
            raise ValueError(f"Unknown revised rule for {source}")
        revised_rules = [{**row, "rule_text": revised_text.get(row["id"], row["rule_text"])}
                         for row in source_rules]
        candidates = [row for row in read(OUT / f"repo_{source}_candidates.csv")
                      if row["split"] == "dev" and row["text_id"] not in excluded]
        by_text = defaultdict(list)
        for row in candidates:
            by_text[row["text_id"]].append(row)
        revised = []
        alternatives = []
        touched_texts = 0
        old_winner_edited = 0
        for text_id, rows in by_text.items():
            usable = [row for row in rows if eligible(row)]
            edits = [row for row in usable if row["rule_id"] in rule_ids]
            if not edits:
                continue
            touched_texts += 1
            original = finals.get((source, text_id))
            if original is None:
                raise ValueError(f"No repository P2 final result: {text_id}")
            winner = original["rule_id"]
            if winner not in {row["rule_id"] for row in usable}:
                raise ValueError(f"P2 winner is outside P1 eligible candidates: {text_id} / {winner}")
            revised.extend(edits)
            if winner in rule_ids:
                old_winner_edited += 1
                alternatives.extend(row for row in usable if row["rule_id"] != winner)
        write(OUT / f"{args.version}_{source}_dev_edited_jobs.csv", revised)
        write(OUT / f"{args.version}_{source}_dev_alternative_jobs.csv", alternatives)
        write_rules(OUT / f"{args.version}_{source}_rules.csv", revised_rules)
        report.append({"source": source, "split": "dev",
                       "target_rule_ids": sorted(rule_ids),
                       "affected_texts": touched_texts,
                       "revised_candidate_jobs": len(revised),
                       "old_winner_edited_texts": old_winner_edited,
                       "original_alternative_jobs": len(alternatives)})
    (OUT / f"{args.version}_targeted_plan.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
