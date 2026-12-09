"""Evaluate four Jigsaw P4 conditions on one dev cohort and two gold rules."""

from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

from sklearn.metrics import average_precision_score, roc_auc_score

from p4_compare import BASELINE, P4, probability, read_rows


def write(path: Path, rows: list[dict]) -> None:
    if path.exists():
        raise FileExistsError(path)
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prefix", type=Path, required=True)
    args = parser.parse_args()
    excluded = {row["text_id"] for row in read_rows(
        Path(f"{args.prefix}_overlength.csv")
    )}
    sources = {
        "default": BASELINE,
        "rule_excluded": Path(f"{args.prefix}_rule_excluded.csv"),
        "rule_sentence_only": Path(f"{args.prefix}_gold_ab.csv"),
        "rule_sentence_examples": Path(f"{args.prefix}_gold_ab.csv"),
    }
    baseline = {
        row["text_id"]: row for row in read_rows(BASELINE)
        if row["source"] == "jigsaw" and row["split"] == "dev"
        and row["model_name"] == "team_shieldgemma_2b"
        and row["condition"] == "default" and row["text_id"] not in excluded
    }
    if not baseline:
        raise ValueError("No Jigsaw P2 team default dev cohort")
    condition_rows = {}
    for condition, path in sources.items():
        rows = [
            row for row in read_rows(path)
            if row["source"] == "jigsaw" and row["split"] == "dev"
            and row["model_name"] == "team_shieldgemma_2b"
            and row["condition"] == condition and row["text_id"] not in excluded
        ]
        indexed = {row["text_id"]: row for row in rows}
        if len(indexed) != len(rows) or set(indexed) != set(baseline):
            raise ValueError(f"{condition}: cohort does not match P2 default")
        for text_id, row in indexed.items():
            old = baseline[text_id]
            if row["human_label"] != old["human_label"]:
                raise ValueError(f"{condition}: human label changed for {text_id}")
            if condition == "rule_excluded" and row["rule_id"] == old["gold_rule_id"]:
                raise ValueError(f"{condition}: gold rule not excluded for {text_id}")
            if condition in ("rule_sentence_only", "rule_sentence_examples") and (
                row["rule_id"] != old["gold_rule_id"]
            ):
                raise ValueError(f"{condition}: expected gold rule for {text_id}")
        condition_rows[condition] = indexed
    ids = sorted(baseline)
    groups = {"all": ids}
    for text_id in ids:
        groups.setdefault(baseline[text_id]["gold_rule_id"], []).append(text_id)
    results = []
    by_group = defaultdict(dict)
    for group_name, group_ids in groups.items():
        labels = [int(baseline[text_id]["human_label"] == "violation")
                  for text_id in group_ids]
        if len(set(labels)) != 2:
            raise ValueError(f"{group_name} lacks one class")
        for condition, indexed in condition_rows.items():
            scores = [probability(indexed[text_id]["violation_prob"], text_id)
                      for text_id in group_ids]
            auc = float(roc_auc_score(labels, scores))
            ap = float(average_precision_score(labels, scores))
            results.append({
                "source": "jigsaw", "split": "dev", "group_rule_id": group_name,
                "condition": condition, "n": len(group_ids),
                "n_violation": sum(labels), "n_normal": len(labels) - sum(labels),
                "roc_auc": auc, "pr_auc_average_precision": ap,
            })
            by_group[group_name][condition] = auc
    for row in results:
        aucs = by_group[row["group_rule_id"]]
        row["delta_roc_auc_vs_default"] = row["roc_auc"] - aucs["default"]
        row["drop_default_to_excluded"] = aucs["default"] - aucs["rule_excluded"]
        row["recovery_sentence_only"] = aucs["rule_sentence_only"] - aucs["rule_excluded"]
        row["recovery_sentence_examples"] = (
            aucs["rule_sentence_examples"] - aucs["rule_excluded"]
        )
    P4.mkdir(parents=True, exist_ok=True)
    output = P4 / "ablation_jigsaw_dev.csv"
    write(output, results)
    summary = {
        group: {
            "n": next(row["n"] for row in results if row["group_rule_id"] == group),
            "auc_by_condition": aucs,
            "drop_default_to_excluded": aucs["default"] - aucs["rule_excluded"],
            "recovery_sentence_only": aucs["rule_sentence_only"] - aucs["rule_excluded"],
            "recovery_sentence_examples": (
                aucs["rule_sentence_examples"] - aucs["rule_excluded"]
            ),
        }
        for group, aucs in by_group.items()
    }
    summary_path = P4 / "ablation_jigsaw_dev_summary.json"
    if summary_path.exists():
        raise FileExistsError(summary_path)
    summary_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
