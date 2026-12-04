"""Compare available DNA dev conditions on exactly the same texts.

This is a partial P4 ablation: Jigsaw condition files and category-level
results are not inferred or fabricated when they are absent.
"""

from __future__ import annotations

import csv
from pathlib import Path

from sklearn.metrics import average_precision_score, roc_auc_score

from p4_compare import BASELINE, P4, ROOT, probability, read_rows


CONDITIONS = {
    "rule_excluded": P4 / "reference_inputs" / "judgments_rule_excluded_dna_dev_aggregated.csv",
    "rule_sentence_only": P4 / "reference_inputs" / "judgments_dna_a_dev.csv",
    "rule_sentence_examples": P4 / "reference_inputs" / "judgments_dna_b_dev.csv",
}


def main() -> None:
    baseline = {
        row["text_id"]: row for row in read_rows(BASELINE)
        if row["source"] == "dna" and row["split"] == "dev"
        and row["model_name"] == "team_shieldgemma_2b" and row["condition"] == "default"
    }
    if len(baseline) != 4464:
        raise ValueError(f"Unexpected DNA dev baseline size: {len(baseline)}")
    ordered_ids = sorted(baseline)
    labels = [int(baseline[text_id]["human_label"] == "violation") for text_id in ordered_ids]
    results = []
    condition_probabilities = {}
    for condition, path in {"default": BASELINE, **CONDITIONS}.items():
        rows = [
            row for row in read_rows(path)
            if row["source"] == "dna" and row["split"] == "dev"
            and row["model_name"] == "team_shieldgemma_2b"
            and (condition != "default" or row["condition"] == "default")
        ]
        by_id = {row["text_id"]: row for row in rows}
        if len(by_id) != len(rows) or by_id.keys() != baseline.keys():
            raise ValueError(f"{condition} does not contain exactly the DNA dev baseline cohort")
        if any(by_id[text_id]["human_label"] != baseline[text_id]["human_label"]
               for text_id in ordered_ids):
            raise ValueError(f"{condition} changed a human label")
        probabilities = [probability(by_id[text_id]["violation_prob"], text_id)
                         for text_id in ordered_ids]
        condition_probabilities[condition] = probabilities
        results.append({
            "source": "dna", "split": "dev", "model_name": "team_shieldgemma_2b",
            "condition": condition, "n": len(labels), "n_violation": sum(labels),
            "roc_auc": float(roc_auc_score(labels, probabilities)),
            "pr_auc_average_precision": float(average_precision_score(labels, probabilities)),
            "input_file": path.as_posix(),
        })
    base_auc = results[0]["roc_auc"]
    base_ap = results[0]["pr_auc_average_precision"]
    for row in results:
        row["delta_roc_auc_vs_default"] = row["roc_auc"] - base_auc
        row["delta_pr_auc_vs_default"] = row["pr_auc_average_precision"] - base_ap
    output = P4 / "ablation_dna_dev.csv"
    with output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(results[0]))
        writer.writeheader()
        writer.writerows(results)
    rules = {row["id"]: row for row in read_rows(ROOT / "data/processed/dna_rules.csv")}
    category_indices = {}
    for index, text_id in enumerate(ordered_ids):
        gold = baseline[text_id]["gold_rule_id"]
        if gold not in rules or rules[gold]["level"] != "minor":
            raise ValueError(f"Missing gold leaf rule for {text_id}")
        mid_id = rules[gold]["parent_id"]
        if mid_id not in rules or rules[mid_id]["level"] != "mid":
            raise ValueError(f"Missing middle category for {text_id}")
        category_indices.setdefault(mid_id, []).append(index)
    if len(category_indices) != 12:
        raise ValueError(f"Expected 12 DNA harm categories, got {len(category_indices)}")
    category_rows = []
    for mid_id, indices in sorted(category_indices.items()):
        subset_labels = [labels[index] for index in indices]
        if len(set(subset_labels)) != 2:
            raise ValueError(f"Cannot calculate AUC for {mid_id}: one human-label class")
        base_scores = [condition_probabilities["default"][index] for index in indices]
        category_base_auc = float(roc_auc_score(subset_labels, base_scores))
        for condition, probabilities in condition_probabilities.items():
            selected = [probabilities[index] for index in indices]
            auc = float(roc_auc_score(subset_labels, selected))
            category_rows.append({
                "source": "dna", "split": "dev", "category_rule_id": mid_id,
                "category_name": rules[mid_id]["rule_text"],
                "condition": condition, "n": len(indices),
                "n_violation": sum(subset_labels), "roc_auc": auc,
                "pr_auc_average_precision": float(average_precision_score(subset_labels, selected)),
                "delta_roc_auc_vs_default": auc - category_base_auc,
            })
    category_output = P4 / "ablation_dna_dev_by_category.csv"
    with category_output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(category_rows[0]))
        writer.writeheader()
        writer.writerows(category_rows)
    for row in results:
        print(row["condition"], "n=", row["n"], "ROC-AUC=", round(row["roc_auc"], 4),
              "PR-AUC=", round(row["pr_auc_average_precision"], 4))
    print(f"Wrote {output}")
    print(f"Wrote {category_output}: {len(category_indices)} categories")


if __name__ == "__main__":
    main()
