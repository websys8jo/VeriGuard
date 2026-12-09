"""Compare stored P1 and P4 search candidates on a fixed P2 split."""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
JOB_FIELDS = ("text_id", "source", "split", "rule_id", "candidate_rank",
              "similarity", "tau", "bfs_passed", "is_fallback")


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def eligible(row: dict[str, str]) -> bool:
    return row["bfs_passed"] == "true" or row["is_fallback"] == "true"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--split", choices=("dev", "test"), default="dev")
    parser.add_argument("--revised-candidates", type=Path, required=True)
    parser.add_argument("--output-prefix", type=Path, required=True)
    args = parser.parse_args()
    summary_path = Path(f"{args.output_prefix}_summary.json")
    detail_path = Path(f"{args.output_prefix}_changed_texts.csv")
    jobs_path = Path(f"{args.output_prefix}_new_eligible_jobs.csv")
    if any(path.exists() for path in (summary_path, detail_path, jobs_path)):
        parser.error("Output already exists")
    cohort = {
        row["text_id"] for row in read(ROOT / "shared_outputs/p2/judgments.csv")
        if row["source"] == args.source and row["split"] == args.split
        and row["model_name"] == "team_shieldgemma_2b"
        and row["condition"] == "default"
    }

    def group(path: Path) -> dict[str, list[dict[str, str]]]:
        grouped = defaultdict(list)
        seen = set()
        for row in read(path):
            if row["source"] != args.source or row["split"] != args.split or row["text_id"] not in cohort:
                continue
            key = (row["text_id"], row["rule_id"])
            if key in seen:
                raise ValueError(f"Duplicate candidate in {path}: {key}")
            seen.add(key)
            grouped[row["text_id"]].append(row)
        if set(grouped) != cohort:
            raise ValueError(f"Candidate {args.split} cohort mismatch in {path}")
        for rows in grouped.values():
            rows.sort(key=lambda row: int(row["candidate_rank"]))
        return grouped

    original = group(ROOT / f"shared_outputs/p4/experiments/repo_{args.source}{'_test' if args.split == 'test' else ''}_candidates.csv")
    revised = group(args.revised_candidates)
    counts = Counter()
    details = []
    jobs = []
    for text_id in sorted(cohort):
        old_rows, new_rows = original[text_id], revised[text_id]
        old_ranked = [row["rule_id"] for row in old_rows]
        new_ranked = [row["rule_id"] for row in new_rows]
        old_eligible = {row["rule_id"] for row in old_rows if eligible(row)}
        new_eligible = {row["rule_id"] for row in new_rows if eligible(row)}
        added = new_eligible - old_eligible
        removed = old_eligible - new_eligible
        changed_top1 = old_ranked[0] != new_ranked[0]
        changed_topk_set = set(old_ranked) != set(new_ranked)
        changed_eligible = old_eligible != new_eligible
        changed_fallback = any(row["is_fallback"] == "true" for row in old_rows) != any(
            row["is_fallback"] == "true" for row in new_rows
        )
        counts["top1_changed_texts"] += changed_top1
        counts["top5_set_changed_texts"] += changed_topk_set
        counts["eligible_set_changed_texts"] += changed_eligible
        counts["fallback_changed_texts"] += changed_fallback
        counts["new_eligible_candidate_pairs"] += len(added)
        counts["removed_eligible_candidate_pairs"] += len(removed)
        if changed_top1 or changed_topk_set or changed_eligible or changed_fallback:
            details.append({
                "text_id": text_id, "source": args.source, "split": args.split,
                "old_top1": old_ranked[0], "new_top1": new_ranked[0],
                "old_top5": ";".join(old_ranked), "new_top5": ";".join(new_ranked),
                "old_eligible": ";".join(sorted(old_eligible)),
                "new_eligible": ";".join(sorted(new_eligible)),
                "new_eligible_count": len(added), "removed_eligible_count": len(removed),
            })
        jobs.extend({field: row[field] for field in JOB_FIELDS}
                    for row in new_rows if row["rule_id"] in added)
    args.output_prefix.parent.mkdir(parents=True, exist_ok=True)
    with detail_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=(
            "text_id", "source", "split", "old_top1", "new_top1", "old_top5",
            "new_top5", "old_eligible", "new_eligible", "new_eligible_count",
            "removed_eligible_count"))
        writer.writeheader()
        writer.writerows(details)
    with jobs_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=JOB_FIELDS)
        writer.writeheader()
        writer.writerows(jobs)
    summary = {"source": args.source, "split": args.split, "p2_texts": len(cohort),
               "changed_texts": len(details), **dict(counts),
               "status": "exploratory_search_change_only"}
    summary_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
