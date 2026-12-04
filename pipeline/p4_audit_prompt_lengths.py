"""Audit P4 B-prompt length without running model inference."""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
from transformers import AutoTokenizer


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "shared_outputs/shieldgemma"))
import team_judge  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--candidates", type=Path, required=True)
    parser.add_argument("--rules", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists():
        parser.error(f"Output exists: {args.output}")
    candidates = pd.read_csv(args.candidates, keep_default_na=False)
    texts = pd.read_csv(ROOT / f"data/processed/{args.source}_texts.csv", keep_default_na=False)
    rules = pd.read_csv(args.rules, keep_default_na=False)
    jobs = candidates.merge(
        texts[["id", "raw_text", "context"]].rename(columns={"id": "text_id"}),
        on="text_id", how="left", validate="many_to_one",
    ).merge(
        rules[["id", "rule_text"]].rename(columns={"id": "rule_id"}),
        on="rule_id", how="left", validate="many_to_one",
    )
    if jobs[["raw_text", "rule_text"]].isna().any().any():
        raise ValueError("Missing text or rule")
    examples = json.loads((ROOT / "shared_outputs/p4/reference_inputs/b_examples_variants.json")
                          .read_text(encoding="utf-8"))
    tokenizer = AutoTokenizer.from_pretrained(team_judge.MODEL_ID)
    tokenizer.padding_side = "left"
    failures = []
    for row in jobs.itertuples(index=False):
        guideline = team_judge.policies(
            row.rule_text, {**examples[row.rule_id], "revised_rule": row.rule_text}
        )[1]
        candidate = SimpleNamespace(text_id=row.text_id, rule_id=row.rule_id,
                                    source=row.source, context=row.context,
                                    raw_text=row.raw_text)
        try:
            team_judge.build_prompts(tokenizer, candidate, (guideline,))
        except ValueError as error:
            if "exceeds" not in str(error):
                raise
            zero_context = SimpleNamespace(**{**vars(candidate), "context": ""})
            chat = ([{"role": "user", "content": zero_context.raw_text}]
                    if row.source == "jigsaw" else
                    [{"role": "user", "content": ""},
                     {"role": "assistant", "content": zero_context.raw_text}])
            prompt = tokenizer.apply_chat_template(chat, guideline=guideline, tokenize=False)
            minimum_tokens = team_judge.encode(tokenizer, [prompt]).input_ids.shape[1]
            failures.append({"text_id": row.text_id, "rule_id": row.rule_id,
                             "minimum_tokens_without_context": minimum_tokens,
                             "raw_text_characters": len(row.raw_text),
                             "guideline_characters": len(guideline)})
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=(
            "text_id", "rule_id", "minimum_tokens_without_context",
            "raw_text_characters", "guideline_characters"))
        writer.writeheader()
        writer.writerows(failures)
    print(f"audited={len(jobs)} overlength={len(failures)} output={args.output}")


if __name__ == "__main__":
    main()
