"""Evaluate P4 tau or rule-selection priority using original team B scores.

Dev only. The supplied original top-k score file must first reproduce the
stored P2 default for every text. The alternate candidate table may change
BFS/tau flags but must keep the same text/rule pairs and similarities.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

from p4_reaggregate_original_candidates import ROOT, probability, read


FIELDS = (
    "text_id", "source", "split", "model_name", "condition", "rule_id",
    "violation_prob", "human_label", "baseline_violation_prob",
    "baseline_rule_id", "threshold", "revision_id",
)


def eligible(row: dict[str, str]) -> bool:
    return row["bfs_passed"] == "true" or row["is_fallback"] == "true"


def candidates(path: Path, source: str, cohort: set[str]) -> dict[str, list[dict[str, str]]]:
    result = defaultdict(list)
    seen = set()
    for row in read(path):
        if row["source"] != source or row["split"] != "dev" or row["text_id"] not in cohort:
            continue
        key = (row["text_id"], row["rule_id"])
        if key in seen:
            raise ValueError(f"Duplicate candidate in {path}: {key}")
        seen.add(key)
        result[row["text_id"]].append(row)
    if set(result) != cohort:
        raise ValueError(f"Candidate cohort mismatch in {path}: {len(result)} vs {len(cohort)}")
    for rows in result.values():
        ranks = [int(row["candidate_rank"]) for row in rows]
        if sorted(ranks) != list(range(1, len(rows) + 1)):
            raise ValueError(f"Incomplete candidate ranks in {path}")
    return result


def max_score(rows: list[dict[str, str]], scores: dict[tuple[str, str], float]) -> dict[str, str]:
    return max(rows, key=lambda row: (
        scores[(row["text_id"], row["rule_id"])], -int(row["candidate_rank"])
    ))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--original-candidates", type=Path, required=True)
    parser.add_argument("--scenario-candidates", type=Path, required=True)
    parser.add_argument("--priority", choices=("max_probability", "similarity_rank"),
                        default="max_probability")
    parser.add_argument("--scenario-id", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    parser.add_argument("--tolerance", type=float, default=1e-5)
    args = parser.parse_args()
    if args.output.exists() or args.summary.exists():
        parser.error("Output already exists")
    if not 0 <= args.tolerance <= 0.01:
        parser.error("--tolerance must be between 0 and 0.01")
    baseline_rows = [
        row for row in read(ROOT / "shared_outputs/p2/judgments.csv")
        if row["source"] == args.source and row["split"] == "dev"
        and row["model_name"] == "team_shieldgemma_2b"
        and row["condition"] == "default"
    ]
    baseline = {row["text_id"]: row for row in baseline_rows}
    if len(baseline) != len(baseline_rows):
        raise ValueError("Duplicate P2 text IDs")
    old = candidates(
        ROOT / f"shared_outputs/p4/experiments/repo_{args.source}_candidates.csv",
        args.source, set(baseline),
    )
    scenario = candidates(args.scenario_candidates, args.source, set(baseline))
    original_pairs = {(text_id, row["rule_id"]) for text_id, rows in old.items() for row in rows}
    tau_values = set()
    for text_id, rows in scenario.items():
        old_by_rule = {row["rule_id"]: row for row in old[text_id]}
        if {row["rule_id"] for row in rows} != set(old_by_rule):
            raise ValueError(f"Scenario changed the top-k candidate set for {text_id}")
        for row in rows:
            before = old_by_rule[row["rule_id"]]
            if int(row["candidate_rank"]) != int(before["candidate_rank"]):
                raise ValueError(f"Scenario changed candidate rank for {text_id}")
            if abs(float(row["similarity"]) - float(before["similarity"])) > 1e-7:
                raise ValueError(f"Scenario changed similarity for {text_id}")
            tau_values.add(float(row["tau"]))
    if len(tau_values) != 1:
        raise ValueError("Scenario mixes tau values")

    scores = {}
    for row in read(args.original_candidates):
        if row["source"] != args.source or row["split"] != "dev":
            continue
        if row["text_id"] not in baseline:
            continue
        if row.get("model_name") and row["model_name"] != "team_shieldgemma_2b":
            raise ValueError("Wrong model in original candidate scores")
        if row.get("condition") and row["condition"] != "default":
            raise ValueError("Wrong condition in original candidate scores")
        key = (row["text_id"], row["rule_id"])
        if key not in original_pairs or key in scores:
            raise ValueError(f"Unexpected or duplicate original candidate: {key}")
        if row.get("human_label") and row["human_label"] != baseline[row["text_id"]]["human_label"]:
            raise ValueError(f"Human label mismatch for {key}")
        scores[key] = probability(row, args.original_candidates)
    if scores.keys() != original_pairs:
        missing = original_pairs - scores.keys()
        raise ValueError(f"Original top-k candidate scores incomplete: {len(missing)} missing")

    # This validation makes the team's stored P2 final result the baseline.
    mismatches = []
    for text_id, rows in old.items():
        winner = max_score([row for row in rows if eligible(row)], scores)
        stored = baseline[text_id]
        replay = scores[(text_id, winner["rule_id"])]
        if winner["rule_id"] != stored["rule_id"] or abs(replay - float(stored["violation_prob"])) > args.tolerance:
            mismatches.append((text_id, winner["rule_id"], stored["rule_id"], replay,
                               stored["violation_prob"]))
    if mismatches:
        raise ValueError(f"Original candidate file does not reproduce P2: {len(mismatches)}; {mismatches[:3]}")

    final = []
    counts = {"selected_rule_changed": 0, "predicted_label_changed": 0,
              "corrected": 0, "new_error": 0}
    for text_id, rows in sorted(scenario.items()):
        usable = [row for row in rows if eligible(row)]
        if not usable:
            raise ValueError(f"No BFS-passed or fallback candidate for {text_id}")
        if args.priority == "max_probability":
            chosen = max_score(usable, scores)
        else:
            chosen = min(usable, key=lambda row: int(row["candidate_rank"]))
        stored = baseline[text_id]
        selected_id = chosen["rule_id"]
        new_prob = scores[(text_id, selected_id)]
        old_prob = float(stored["violation_prob"])
        threshold = float(stored["threshold"])
        before = old_prob >= threshold
        after = new_prob >= threshold
        counts["selected_rule_changed"] += selected_id != stored["rule_id"]
        counts["predicted_label_changed"] += before != after
        if before != after:
            correct_after = after == (stored["human_label"] == "violation")
            counts["corrected" if correct_after else "new_error"] += 1
        final.append({
            "text_id": text_id, "source": args.source, "split": "dev",
            "model_name": "team_shieldgemma_2b", "condition": "default",
            "rule_id": selected_id, "violation_prob": new_prob,
            "human_label": stored["human_label"],
            "baseline_violation_prob": stored["violation_prob"],
            "baseline_rule_id": stored["rule_id"], "threshold": stored["threshold"],
            "revision_id": args.scenario_id,
        })
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(final)
    summary = {
        "source": args.source, "split": "dev", "scenario_id": args.scenario_id,
        "tau": next(iter(tau_values)), "priority": args.priority,
        "texts": len(final), "original_topk_scores": len(scores),
        "p2_replay_mismatches": 0, **counts,
        "note": "P4 what-if only; the official P2 default still uses tau=0.02 and maximum violation probability.",
    }
    args.summary.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
