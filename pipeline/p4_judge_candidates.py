"""Run the frozen team B prompt on P4 top-five candidate rules.

This produces candidate-level probabilities. Aggregate them with
p4_aggregate.py before computing text-level P4 metrics.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "shared_outputs" / "shieldgemma"))
import team_judge  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--split", choices=("dev", "test"), required=True)
    parser.add_argument("--candidates", type=Path, required=True)
    parser.add_argument("--rules", type=Path, required=True)
    parser.add_argument("--examples", type=Path,
                        default=ROOT / "shared_outputs/p4/reference_inputs/b_examples_variants.json")
    parser.add_argument("--excluded-example-ids", type=Path,
                        default=ROOT / "shared_outputs/p4/reference_inputs/b_example_dev_ids.csv")
    parser.add_argument("--excluded-text-ids", type=Path,
                        help="Audited P4 overlength text IDs; exclude before GPU inference")
    parser.add_argument("--revision", default="main", help="ShieldGemma model revision")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--limit-texts", type=int,
                        help="Pilot only: process the first N text IDs in sorted order")
    args = parser.parse_args()
    if args.limit_texts is not None and args.limit_texts < 1:
        parser.error("--limit-texts must be positive")
    if args.output.exists():
        parser.error(f"Output exists: {args.output}")
    candidates = pd.read_csv(args.candidates, keep_default_na=False)
    candidates = candidates[(candidates.source == args.source) & (candidates.split == args.split)]
    if candidates.empty or candidates.duplicated(["text_id", "rule_id"]).any():
        raise ValueError("Empty or duplicate candidate pairs")
    texts = pd.read_csv(ROOT / "data/processed" / f"{args.source}_texts.csv", keep_default_na=False)
    rules = pd.read_csv(args.rules, keep_default_na=False)
    if args.split == "dev":
        excluded = pd.read_csv(args.excluded_example_ids)
        excluded_ids = set(excluded.loc[excluded.source == args.source, "text_id"])
        candidates = candidates[~candidates.text_id.isin(excluded_ids)]
    if args.excluded_text_ids is not None:
        excluded = pd.read_csv(args.excluded_text_ids)
        if "text_id" not in excluded:
            raise ValueError("Exclusion file needs text_id")
        candidates = candidates[~candidates.text_id.isin(set(excluded.text_id))]
    if args.limit_texts is not None:
        selected_ids = set(sorted(candidates.text_id.unique())[:args.limit_texts])
        candidates = candidates[candidates.text_id.isin(selected_ids)]
    jobs = (
        candidates.merge(
            texts[["id", "split", "raw_text", "context", "human_label"]]
            .rename(columns={"id": "text_id", "split": "text_split"}),
            on="text_id", how="left", validate="many_to_one",
        )
        .merge(rules[["id", "rule_text"]].rename(columns={"id": "rule_id"}),
               on="rule_id", how="left", validate="many_to_one")
    )
    if jobs[["raw_text", "rule_text", "text_split"]].isna().any().any():
        raise ValueError("Candidate text or rule is missing")
    if (jobs["split"] != jobs["text_split"]).any():
        raise ValueError("Candidate and text splits disagree")
    examples = json.loads(args.examples.read_text(encoding="utf-8"))
    missing = sorted(set(jobs.rule_id) - examples.keys())
    if missing:
        raise ValueError(f"Missing B examples for candidate rules: {missing}")
    jobs["context"] = jobs["context"].fillna("")
    prepared = []
    for row in jobs.itertuples(index=False):
        variant = {**examples[row.rule_id], "revised_rule": row.rule_text}
        guideline = team_judge.policies(row.rule_text, variant)[1]
        prepared.append((row, (guideline,)))
    print(f"{args.source}/{args.split}: {jobs.text_id.nunique()} texts, {len(prepared)} candidate judgments")
    if not args.dry_run:
        team_judge.run(prepared, args.output, args.revision, ("default",))


if __name__ == "__main__":
    main()
