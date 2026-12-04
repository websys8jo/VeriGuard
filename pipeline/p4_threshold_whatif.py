"""Recalculate P4 threshold changes from existing final default probabilities.

ROC-AUC and PR-AUC remain unchanged under a threshold-only change; this
script records F1, kappa, and which individual judgments flip.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
from pathlib import Path

from p4_compare import BASELINE, MANIFEST, P4, digest, probability, read_rows, scores


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--split", choices=("dev", "test"), default="dev")
    parser.add_argument("--threshold", type=float, required=True)
    parser.add_argument("--final-test", action="store_true")
    parser.add_argument("--output-dir", type=Path, default=P4 / "whatif")
    args = parser.parse_args()
    if not math.isfinite(args.threshold) or not 0 <= args.threshold <= 1:
        parser.error("--threshold must be finite and between 0 and 1")
    if args.split == "test" and not args.final_test:
        parser.error("test is reserved for a frozen scenario; pass --final-test")
    if args.split == "dev" and args.final_test:
        parser.error("--final-test is valid only with --split test")

    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if digest(BASELINE) != manifest["inputs_sha256"]["shared_outputs/p2/judgments.csv"]:
        raise ValueError("Baseline judgments.csv changed since p4_prepare.py ran")
    baseline_threshold = float(manifest["thresholds_by_source"][args.source])
    rows = [
        row for row in read_rows(BASELINE)
        if row["source"] == args.source and row["split"] == args.split
        and row["model_name"] == "team_shieldgemma_2b" and row["condition"] == "default"
    ]
    if len(rows) != len({row["text_id"] for row in rows}) or not rows:
        raise ValueError("Expected one team default result per text")
    labels = [int(row["human_label"] == "violation") for row in rows]
    probabilities = [probability(row["violation_prob"], row["text_id"]) for row in rows]
    baseline_metrics = scores(labels, probabilities, baseline_threshold)
    whatif_metrics = scores(labels, probabilities, args.threshold)
    changed = []
    for row, p in zip(rows, probabilities):
        before = "violation" if p >= baseline_threshold else "normal"
        after = "violation" if p >= args.threshold else "normal"
        if before != after:
            changed.append({
                "text_id": row["text_id"], "source": args.source, "split": args.split,
                "gold_rule_id": row["gold_rule_id"], "human_label": row["human_label"],
                "violation_prob": p, "baseline_label": before, "whatif_label": after,
                "result": "corrected" if after == row["human_label"] else "new_error",
            })

    args.output_dir.mkdir(parents=True, exist_ok=True)
    stem = f"threshold_{args.source}_{args.split}_{args.threshold:.6f}".replace(".", "p")
    metrics_path = args.output_dir / f"{stem}_metrics.json"
    flips_path = args.output_dir / f"{stem}_flips.csv"
    if metrics_path.exists() or flips_path.exists():
        raise FileExistsError(f"Scenario already exists: {stem}")
    result = {
        "source": args.source, "split": args.split,
        "baseline_threshold": baseline_threshold, "whatif_threshold": args.threshold,
        "baseline": baseline_metrics, "whatif": whatif_metrics,
        "flip_counts": {
            "corrected": sum(row["result"] == "corrected" for row in changed),
            "new_error": sum(row["result"] == "new_error" for row in changed),
        },
        "note": "Threshold-only change; probabilities and therefore ROC-AUC/PR-AUC are unchanged.",
    }
    metrics_path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    with flips_path.open("w", encoding="utf-8-sig", newline="") as handle:
        fieldnames = ["text_id", "source", "split", "gold_rule_id", "human_label",
                      "violation_prob", "baseline_label", "whatif_label", "result"]
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(changed)
    print(json.dumps({"metrics": str(metrics_path), "flips": str(flips_path),
                      "flip_counts": result["flip_counts"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
