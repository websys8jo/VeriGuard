"""Compare recomputed baseline similarity against the frozen processed scores."""

from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def read_scores(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            yield row["text_id"], row["rule_id"], row["level"], float(row["similarity"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--recomputed", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    original = ROOT / "data/processed" / f"{args.source}_similarity.csv"
    old_rows = list(read_scores(original))
    new_rows = [row for row in read_scores(args.recomputed)
                if args.source != "jigsaw" or row[2] == "minor"]
    old = {(text, rule): (level, score) for text, rule, level, score in old_rows}
    new = {(text, rule): (level, score) for text, rule, level, score in new_rows}
    if len(old) != len(old_rows) or len(new) != len(new_rows) or old.keys() != new.keys():
        raise ValueError("Similarity pair keys or duplicate counts differ")
    if any(old[key][0] != new[key][0] for key in old):
        raise ValueError("Rule levels differ")
    differences = [abs(old[key][1] - new[key][1]) for key in old]
    leaf_old = defaultdict(list)
    leaf_new = defaultdict(list)
    for key, (level, score) in old.items():
        if level == "minor":
            leaf_old[key[0]].append((key[1], score))
            leaf_new[key[0]].append((key[1], new[key][1]))
    rank_changed = 0
    set_changed = 0
    for text_id in leaf_old:
        old_top = [rule for rule, _ in sorted(leaf_old[text_id], key=lambda r: (-r[1], r[0]))[:5]]
        new_top = [rule for rule, _ in sorted(leaf_new[text_id], key=lambda r: (-r[1], r[0]))[:5]]
        rank_changed += old_top != new_top
        set_changed += set(old_top) != set(new_top)
    result = {
        "source": args.source,
        "original_similarity": str(original),
        "recomputed_similarity": str(args.recomputed),
        "pairs": len(old),
        "texts": len(leaf_old),
        "max_absolute_score_difference": max(differences),
        "mean_absolute_score_difference": sum(differences) / len(differences),
        "top5_rank_changed_texts": rank_changed,
        "top5_set_changed_texts": set_changed,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
