"""Aggregate P4 search+sentence changes on a fixed dev/test cohort.

Stored P2 candidate scores are the unchanged baseline. Edited-rule scores and
scores for newly eligible candidates come from DGX. The changed candidate
table may use an anchored similarity delta; that approximation is disclosed
in the output summary and must not be called a final end-to-end result.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

from p4_reaggregate_original_candidates import ROOT, probability, read


FIELDS = ("text_id", "source", "split", "model_name", "condition", "rule_id",
          "violation_prob", "human_label", "baseline_violation_prob",
          "baseline_rule_id", "threshold", "revision_id")


def eligible(row: dict[str, str]) -> bool:
    return row["bfs_passed"] == "true" or row["is_fallback"] == "true"


def load_candidates(path: Path, source: str, split: str,
                    cohort: set[str]) -> dict[str, list[dict[str, str]]]:
    result = defaultdict(list)
    seen = set()
    for row in read(path):
        if row["source"] != source or row["split"] != split or row["text_id"] not in cohort:
            continue
        key = (row["text_id"], row["rule_id"])
        if key in seen:
            raise ValueError(f"Duplicate candidate in {path}: {key}")
        seen.add(key)
        result[row["text_id"]].append(row)
    if set(result) != cohort:
        raise ValueError(f"Candidate cohort mismatch in {path}")
    return result


def scores(path: Path, source: str, split: str,
           cohort: set[str], targets: set[str] | None = None):
    result = {}
    for row in read(path):
        if row["source"] != source or row["split"] != split:
            raise ValueError(f"Wrong source/split in {path}")
        if row["text_id"] not in cohort:
            continue
        if row.get("model_name") and row["model_name"] != "team_shieldgemma_2b":
            raise ValueError(f"Wrong model in {path}")
        if row.get("condition") and row["condition"] != "default":
            raise ValueError(f"Wrong condition in {path}")
        if targets is not None and row["rule_id"] not in targets:
            continue
        key = (row["text_id"], row["rule_id"])
        if key in result:
            raise ValueError(f"Duplicate score in {path}: {key}")
        result[key] = probability(row, path)
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--split", choices=("dev", "test"), default="dev")
    parser.add_argument("--final-test", action="store_true")
    parser.add_argument("--p1-replay-summary", type=Path,
                        help="Validated P1 Kaggle replay for this scenario")
    parser.add_argument("--original-candidates", type=Path, required=True)
    parser.add_argument("--scenario-candidates", type=Path, required=True)
    parser.add_argument("--edited-rule-id", action="append", required=True)
    parser.add_argument("--old-eligible-edited-probs", type=Path, required=True)
    parser.add_argument("--new-eligible-probs", type=Path, required=True)
    parser.add_argument("--excluded-text-ids", type=Path)
    parser.add_argument("--revision-id", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    parser.add_argument("--tolerance", type=float, default=1e-5)
    args = parser.parse_args()
    if args.split == "test":
        if not args.final_test:
            parser.error("test requires --final-test")
        frozen = ROOT / "shared_outputs/p4/dev_frozen_configuration.json"
        if not frozen.exists() or json.loads(frozen.read_text(encoding="utf-8"))["selection_split"] != "dev":
            parser.error("dev-selected settings must be frozen before test")
    elif args.final_test:
        parser.error("--final-test is valid only for test")
    if args.output.exists() or args.summary.exists():
        parser.error("Output already exists")
    targets = set(args.edited_rule_id)
    excluded = ({row["text_id"] for row in read(args.excluded_text_ids)}
                if args.excluded_text_ids else set())
    base_rows = [row for row in read(ROOT / "shared_outputs/p2/judgments.csv")
                 if row["source"] == args.source and row["split"] == args.split
                 and row["model_name"] == "team_shieldgemma_2b"
                 and row["condition"] == "default" and row["text_id"] not in excluded]
    baseline = {row["text_id"]: row for row in base_rows}
    if len(baseline) != len(base_rows):
        raise ValueError("Duplicate P2 baseline text ID")
    old_path = ROOT / f"shared_outputs/p4/experiments/repo_{args.source}{'_test' if args.split == 'test' else ''}_candidates.csv"
    old = load_candidates(old_path, args.source, args.split, set(baseline))
    scenario = load_candidates(args.scenario_candidates, args.source, args.split, set(baseline))
    original = scores(args.original_candidates, args.source, args.split, set(baseline))
    old_pairs = {(text_id, row["rule_id"]) for text_id, rows in old.items() for row in rows}
    if original.keys() != old_pairs:
        raise ValueError(f"Original top-k scores incomplete: {len(old_pairs - original.keys())} missing")
    mismatch = []
    for text_id, rows in old.items():
        usable = [row for row in rows if eligible(row)]
        if not usable:
            raise ValueError(f"No original eligible candidate for {text_id}")
        winner = max(usable, key=lambda row: (
            original[(text_id, row["rule_id"])], -int(row["candidate_rank"])))
        stored = baseline[text_id]
        if (winner["rule_id"] != stored["rule_id"] or
                abs(original[(text_id, winner["rule_id"])] - float(stored["violation_prob"])) > args.tolerance):
            mismatch.append(text_id)
    if mismatch:
        raise ValueError(f"Original candidate file does not reproduce stored P2: {len(mismatch)} texts")

    edited = scores(args.old_eligible_edited_probs, args.source, args.split, set(baseline), targets)
    newly = scores(args.new_eligible_probs, args.source, args.split, set(baseline))
    old_eligible = {(text_id, row["rule_id"]) for text_id, rows in old.items()
                    for row in rows if eligible(row)}
    scenario_eligible = {(text_id, row["rule_id"]) for text_id, rows in scenario.items()
                         for row in rows if eligible(row)}
    if not newly.keys() <= scenario_eligible - old_eligible:
        raise ValueError("New-eligible score file contains a pair already eligible in P1")
    use_counts = Counter()
    output = []
    for text_id, rows in sorted(scenario.items()):
        usable = [row for row in rows if eligible(row)]
        if not usable:
            raise ValueError(f"No revised eligible candidate for {text_id}")
        choices = []
        for row in usable:
            key = (text_id, row["rule_id"])
            if row["rule_id"] in targets:
                if key in newly:
                    value, origin = newly[key], "edited_newly_eligible"
                elif key in edited and key in old_eligible:
                    value, origin = edited[key], "edited_old_eligible"
                else:
                    raise ValueError(f"Missing edited rule score: {key}")
            elif key in original:
                value, origin = original[key], "stored_original_candidate"
            elif key in newly:
                value, origin = newly[key], "unchanged_new_candidate"
            else:
                raise ValueError(f"Missing newly retrieved candidate score: {key}")
            use_counts[origin] += 1
            choices.append((value, -int(row["candidate_rank"]), row["rule_id"]))
        winner_prob, _, winner_rule = max(choices)
        stored = baseline[text_id]
        output.append({"text_id": text_id, "source": args.source, "split": args.split,
                       "model_name": "team_shieldgemma_2b", "condition": "default",
                       "rule_id": winner_rule, "violation_prob": winner_prob,
                       "human_label": stored["human_label"],
                       "baseline_violation_prob": stored["violation_prob"],
                       "baseline_rule_id": stored["rule_id"], "threshold": stored["threshold"],
                       "revision_id": args.revision_id})
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(output)
    summary = {"source": args.source, "split": args.split, "revision_id": args.revision_id,
               "texts": len(output), "edited_rule_ids": sorted(targets),
               "original_p2_replay_mismatches": 0,
               "new_eligible_pairs": len(scenario_eligible - old_eligible),
               "removed_eligible_pairs": len(old_eligible - scenario_eligible),
               "score_origins": dict(use_counts),
               "status": "exploratory_search_delta_and_judgment_combination",
               "caution": "Revised similarity uses a same-run delta anchored to stored P1 scores; validate that assumption before reporting a final integrated P4 effect."}
    if args.p1_replay_summary:
        replay = json.loads(args.p1_replay_summary.read_text(encoding="utf-8"))
        expected_methods = {
            "dna": "p1_kaggle_recipe_full_rule_batch_stored_plus_same_run_delta",
            "jigsaw": "p1_jigsaw_kaggle_context_newline_two_rules_stored_plus_same_run_delta",
        }
        if (replay.get("source") != args.source or
                replay.get("method") != expected_methods[args.source] or
                set(replay.get("edited_rule_ids", [])) != targets or
                replay.get("replay_pairs_abs_diff_above_0_01") != 0 or
                replay.get("replay_max_abs_vs_stored", 1) >= 0.01):
            raise ValueError("P1 replay summary does not validate this scenario")
        summary["status"] = "p1_reproduced_search_delta_and_judgment_combination"
        summary["p1_replay_mean_abs_vs_stored"] = replay["replay_mean_abs_vs_stored"]
        summary["p1_replay_max_abs_vs_stored"] = replay["replay_max_abs_vs_stored"]
        summary["caution"] = "P1 notebook did not pin model revision; baseline replay agrees within 0.01 for every pair."
    args.summary.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
