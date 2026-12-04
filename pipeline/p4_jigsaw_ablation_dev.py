"""Generate missing Jigsaw dev P4 ablation conditions with the frozen team judge.

P2 team default remains the baseline. This scores only the three missing
conditions on the same dev texts. Test rows are not evaluated.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path
from types import SimpleNamespace

from transformers import AutoTokenizer

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "shared_outputs/shieldgemma"))
import team_judge  # noqa: E402


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-prefix", type=Path, required=True)
    parser.add_argument("--audit-only", action="store_true")
    args = parser.parse_args()
    paths = {
        "excluded": Path(f"{args.output_prefix}_overlength.csv"),
        "gold": Path(f"{args.output_prefix}_gold_ab.csv"),
        "excluded_rule": Path(f"{args.output_prefix}_rule_excluded.csv"),
    }
    if any(path.exists() for path in paths.values()):
        parser.error("One or more output files already exist")
    rules = {row["id"]: row for row in read(ROOT / "data/processed/jigsaw_rules.csv")
             if row["level"] == "minor"}
    if len(rules) != 2:
        raise ValueError("Expected two Jigsaw leaf rules")
    examples = json.loads((ROOT / "shared_outputs/p4/reference_inputs/b_examples_variants.json")
                          .read_text(encoding="utf-8"))
    baseline = {row["text_id"] for row in read(ROOT / "shared_outputs/p2/judgments.csv")
                if row["source"] == "jigsaw" and row["split"] == "dev"
                and row["model_name"] == "team_shieldgemma_2b"
                and row["condition"] == "default"}
    texts = {row["id"]: row for row in read(ROOT / "data/processed/jigsaw_texts.csv")
             if row["split"] == "dev" and row["id"] in baseline}
    if set(texts) != baseline:
        raise ValueError("P2 team default and Jigsaw dev text IDs differ")
    tokenizer = AutoTokenizer.from_pretrained(team_judge.MODEL_ID)
    tokenizer.padding_side = "left"
    selected = []
    overlength = []
    for text_id, item in sorted(texts.items()):
        gold_id = item["gold_rule_id"]
        if gold_id not in rules:
            raise ValueError(f"Unknown gold rule: {text_id} / {gold_id}")
        other_id = next(rule_id for rule_id in rules if rule_id != gold_id)
        gold_text = rules[gold_id]["rule_text"]
        original, with_examples, _ = team_judge.policies(
            gold_text, {**examples[gold_id], "revised_rule": gold_text}
        )
        other_policy = team_judge.original_policy(rules[other_id]["rule_text"])[1]
        row = SimpleNamespace(text_id=text_id, source="jigsaw", split="dev",
                              rule_id=gold_id, raw_text=item["raw_text"],
                              context=item["context"], human_label=item["human_label"])
        failed = []
        for condition, policy in zip(
            ("rule_sentence_only", "rule_sentence_examples", "rule_excluded"),
            (original, with_examples, other_policy), strict=True
        ):
            try:
                team_judge.build_prompts(tokenizer, row, (policy,))
            except ValueError as error:
                if "exceeds" not in str(error):
                    raise
                failed.append(condition)
        if failed:
            overlength.append({"text_id": text_id, "reason": "exceeds_2048",
                               "conditions": ";".join(failed)})
        else:
            selected.append((row, other_id, original, with_examples, other_policy))
    print(f"Jigsaw dev baseline={len(baseline)}, eligible={len(selected)}, overlength={len(overlength)}")
    if args.audit_only:
        return
    args.output_prefix.parent.mkdir(parents=True, exist_ok=True)
    with paths["excluded"].open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=("text_id", "reason", "conditions"))
        writer.writeheader()
        writer.writerows(overlength)
    gold_jobs = [(row, (original, with_examples))
                 for row, _, original, with_examples, _ in selected]
    excluded_jobs = [
        (SimpleNamespace(**{**vars(row), "rule_id": other_id}), (other_policy,))
        for row, other_id, _, _, other_policy in selected
    ]
    team_judge.run(gold_jobs, paths["gold"], "main",
                   ("rule_sentence_only", "rule_sentence_examples"))
    team_judge.run(excluded_jobs, paths["excluded_rule"], "main", ("rule_excluded",))


if __name__ == "__main__":
    main()
