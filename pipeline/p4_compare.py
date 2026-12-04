"""Compare a revised P4 team judgment with the frozen P2 baseline.

Input is one final default violation probability per text, after any changed
similarity, BFS, and candidate aggregation have already been applied.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import re
from pathlib import Path

from sklearn.metrics import (
    average_precision_score,
    cohen_kappa_score,
    f1_score,
    roc_auc_score,
)


ROOT = Path(__file__).resolve().parents[1]
P4 = ROOT / "shared_outputs" / "p4"
BASELINE = ROOT / "shared_outputs" / "p2" / "judgments.csv"
MANIFEST = P4 / "baseline_manifest.json"


def digest(path: Path) -> str:
    sha = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def read_rows(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def probability(value: str, text_id: str) -> float:
    try:
        result = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid probability for {text_id}: {value!r}") from exc
    if not math.isfinite(result) or not 0 <= result <= 1:
        raise ValueError(f"Probability outside [0, 1] for {text_id}: {value!r}")
    return result


def scores(labels: list[int], probabilities: list[float], threshold: float) -> dict:
    predictions = [int(p >= threshold) for p in probabilities]
    return {
        "n": len(labels),
        "positive_n": sum(labels),
        "roc_auc": float(roc_auc_score(labels, probabilities)),
        "pr_auc_average_precision": float(average_precision_score(labels, probabilities)),
        "f1_violation": float(f1_score(labels, predictions, zero_division=0)),
        "cohen_kappa": float(cohen_kappa_score(labels, predictions)),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, default=BASELINE,
                        help="P2 baseline by default; a same-run baseline replay may be supplied")
    parser.add_argument("--revised", required=True, type=Path)
    parser.add_argument("--revision-id", required=True)
    parser.add_argument("--source", required=True, choices=("dna", "jigsaw"))
    parser.add_argument("--split", required=True, choices=("dev", "test"))
    parser.add_argument("--output-dir", type=Path, default=P4 / "comparisons")
    parser.add_argument("--excluded-text-ids", type=Path,
                        help="Audited overlength IDs removed from both compared cohorts")
    parser.add_argument("--final-test", action="store_true", help="Explicitly unlock one final test evaluation")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9_-]+", args.revision_id):
        parser.error("--revision-id may contain only letters, numbers, _ and -")
    if args.split == "test" and not args.final_test:
        parser.error("test is reserved for a frozen revision; pass --final-test")
    if args.split == "dev" and args.final_test:
        parser.error("--final-test is valid only with --split test")

    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    baseline_key = "shared_outputs/p2/judgments.csv"
    baseline_bytes = BASELINE.read_bytes()
    byte_sha = hashlib.sha256(baseline_bytes).hexdigest()
    lf_sha = hashlib.sha256(baseline_bytes.replace(b"\r\n", b"\n")).hexdigest()
    if (byte_sha != manifest["inputs_sha256"][baseline_key] and
            lf_sha != manifest.get("canonical_lf_sha256", {}).get(baseline_key)):
        raise ValueError("Baseline judgments.csv changed since p4_prepare.py ran")
    threshold = float(manifest["thresholds_by_source"][args.source])
    excluded = ({row["text_id"] for row in read_rows(args.excluded_text_ids)}
                if args.excluded_text_ids is not None else set())
    baseline = [
        row for row in read_rows(args.baseline)
        if row["source"] == args.source and row["split"] == args.split
        and row["model_name"] == "team_shieldgemma_2b" and row["condition"] == "default"
        and row["text_id"] not in excluded
    ]
    revised = [
        row for row in read_rows(args.revised)
        if row["source"] == args.source and row["split"] == args.split
        and row["text_id"] not in excluded
    ]
    baseline_by_id = {row["text_id"]: row for row in baseline}
    revised_by_id = {row["text_id"]: row for row in revised}
    if len(baseline_by_id) != len(baseline) or len(revised_by_id) != len(revised):
        raise ValueError("Duplicate text_id in baseline or revised result")
    anchor = {
        row["text_id"]: row for row in read_rows(BASELINE)
        if row["source"] == args.source and row["split"] == args.split
        and row["model_name"] == "team_shieldgemma_2b" and row["condition"] == "default"
        and row["text_id"] not in excluded
    }
    if baseline_by_id.keys() != anchor.keys() or any(
        baseline_by_id[text_id]["human_label"] != anchor[text_id]["human_label"]
        for text_id in anchor
    ):
        raise ValueError("Baseline replay must match P2 text IDs and human labels")
    if baseline_by_id.keys() != revised_by_id.keys():
        missing = len(baseline_by_id.keys() - revised_by_id.keys())
        extra = len(revised_by_id.keys() - baseline_by_id.keys())
        raise ValueError(f"Revised result must cover the same cohort: missing={missing}, extra={extra}")
    if not baseline:
        raise ValueError("No baseline rows for this source and split")

    paired = []
    for text_id in sorted(baseline_by_id):
        old, new = baseline_by_id[text_id], revised_by_id[text_id]
        if "human_label" in new and new["human_label"] != old["human_label"]:
            raise ValueError(f"Human label changed for {text_id}")
        label = old["human_label"]
        if label not in ("violation", "normal"):
            raise ValueError(f"Unrecognized human label for {text_id}: {label}")
        old_p = probability(old["violation_prob"], text_id)
        new_p = probability(new["violation_prob"], text_id)
        old_pred = "violation" if old_p >= threshold else "normal"
        new_pred = "violation" if new_p >= threshold else "normal"
        old_correct, new_correct = old_pred == label, new_pred == label
        status = (
            "corrected" if not old_correct and new_correct else
            "new_error" if old_correct and not new_correct else
            "still_correct" if old_correct else "still_wrong"
        )
        paired.append({
            "text_id": text_id,
            "source": args.source,
            "split": args.split,
            "gold_rule_id": old["gold_rule_id"],
            "human_label": label,
            "threshold": threshold,
            "baseline_prob": old_p,
            "revised_prob": new_p,
            "baseline_predicted_label": old_pred,
            "revised_predicted_label": new_pred,
            "flip_status": status,
        })

    labels = [int(row["human_label"] == "violation") for row in paired]
    old_probs = [row["baseline_prob"] for row in paired]
    new_probs = [row["revised_prob"] for row in paired]
    old_metrics = scores(labels, old_probs, threshold)
    new_metrics = scores(labels, new_probs, threshold)
    fields = ("roc_auc", "pr_auc_average_precision", "f1_violation", "cohen_kappa")
    counts = {name: sum(row["flip_status"] == name for row in paired)
              for name in ("corrected", "new_error", "still_correct", "still_wrong")}
    result = {
        "revision_id": args.revision_id,
        "source": args.source,
        "split": args.split,
        "threshold": threshold,
        "excluded_text_ids": sorted(excluded),
        "baseline": old_metrics,
        "revised": new_metrics,
        "delta": {name: new_metrics[name] - old_metrics[name] for name in fields},
        "flip_counts": counts,
        "baseline_input": str(args.baseline.resolve()),
        "baseline_input_sha256": digest(args.baseline),
        "revised_input": str(args.revised.resolve()),
        "revised_input_sha256": digest(args.revised),
    }
    output_dir = args.output_dir
    output_dir.mkdir(parents=True, exist_ok=True)
    stem = f"{args.revision_id}_{args.source}_{args.split}"
    metrics_path = output_dir / f"{stem}_metrics.json"
    flips_path = output_dir / f"{stem}_flips.csv"
    if metrics_path.exists() or flips_path.exists():
        raise FileExistsError(f"Comparison already exists for {stem}; use a new revision ID")
    metrics_path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    with flips_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(paired[0]))
        writer.writeheader()
        writer.writerows(paired)
    print(json.dumps({"metrics": str(metrics_path), "flips": str(flips_path),
                      "flip_counts": counts, "delta": result["delta"]}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
