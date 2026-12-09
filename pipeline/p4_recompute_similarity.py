"""Recompute full source similarity after selected P4 rule-text revisions.

Run this on a machine with all-roberta-large-v1 available. Both baseline and
revised scores are created in one run so model/version drift is visible.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
MODEL = "sentence-transformers/all-roberta-large-v1"


def read_rows(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def write_rows(path: Path, fieldnames: list[str], rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--rule-id", action="append", required=True,
                        help="Select a rule ID from revision_proposals.json; repeat as needed")
    parser.add_argument("--proposals", type=Path, default=ROOT / "shared_outputs/p4/revision_proposals.json")
    parser.add_argument("--output-prefix", type=Path, required=True)
    parser.add_argument("--model", default=MODEL)
    parser.add_argument("--device", default="cuda", help="SentenceTransformer device, e.g. cuda or cpu")
    parser.add_argument("--batch-size", type=int, default=32)
    args = parser.parse_args()
    if args.batch_size < 1 or len(set(args.rule_id)) != len(args.rule_id):
        parser.error("Use a positive batch size and distinct rule IDs")
    prefix = args.output_prefix
    paths = {
        "baseline_similarity": Path(f"{prefix}_baseline_similarity.csv"),
        "revised_similarity": Path(f"{prefix}_revised_similarity.csv"),
        "revised_rules": Path(f"{prefix}_revised_rules.csv"),
        "manifest": Path(f"{prefix}_manifest.json"),
    }
    if any(path.exists() for path in paths.values()):
        parser.error("One or more output files already exist; choose a new output prefix")
    prefix.parent.mkdir(parents=True, exist_ok=True)

    text_path = ROOT / "data/processed" / f"{args.source}_texts.csv"
    rule_path = ROOT / "data/processed" / f"{args.source}_rules.csv"
    texts = read_rows(text_path)
    rules = read_rows(rule_path)
    proposals = json.loads(args.proposals.read_text(encoding="utf-8"))
    revisions = {item["rule_id"]: item for item in proposals if item["source"] == args.source}
    by_id = {rule["id"]: rule for rule in rules}
    for rule_id in args.rule_id:
        if rule_id not in revisions or rule_id not in by_id or by_id[rule_id]["level"] != "minor":
            parser.error(f"Not a proposed leaf rule for {args.source}: {rule_id}")

    from sentence_transformers import SentenceTransformer

    model = SentenceTransformer(args.model, device=args.device)
    text_inputs = [
        f"Context: {row['context'].strip()}\nText: {row['raw_text'].strip()}"
        if row["context"].strip() else row["raw_text"].strip()
        for row in texts
    ]
    text_embeddings = model.encode(
        text_inputs, batch_size=args.batch_size, show_progress_bar=True,
        normalize_embeddings=True, convert_to_numpy=True,
    )
    original_rule_embeddings = model.encode(
        [rule["rule_text"] for rule in rules], batch_size=args.batch_size,
        show_progress_bar=True, normalize_embeddings=True, convert_to_numpy=True,
    )
    revised_rules = [dict(rule) for rule in rules]
    for rule in revised_rules:
        if rule["id"] in args.rule_id:
            rule["rule_text"] = revisions[rule["id"]]["revised_rule"]
    revised_rule_embeddings = model.encode(
        [rule["rule_text"] for rule in revised_rules], batch_size=args.batch_size,
        show_progress_bar=True, normalize_embeddings=True, convert_to_numpy=True,
    )
    baseline_scores = text_embeddings @ original_rule_embeddings.T
    revised_scores = text_embeddings @ revised_rule_embeddings.T
    similarity_fields = ["text_id", "rule_id", "level", "similarity"]
    for name, score_matrix in (
        ("baseline_similarity", baseline_scores),
        ("revised_similarity", revised_scores),
    ):
        with paths[name].open("w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow(similarity_fields)
            for text, scores in zip(texts, score_matrix, strict=True):
                for rule, score in zip(rules, scores, strict=True):
                    writer.writerow((text["id"], rule["id"], rule["level"], float(score)))
    write_rows(paths["revised_rules"], list(rules[0]), revised_rules)
    unchanged_indices = [i for i, rule in enumerate(rules) if rule["id"] not in args.rule_id]
    unchanged_diff = float(np.max(np.abs(
        baseline_scores[:, unchanged_indices] - revised_scores[:, unchanged_indices]
    )))
    manifest = {
        "source": args.source, "model": args.model, "device": args.device,
        "batch_size": args.batch_size, "revised_rule_ids": args.rule_id,
        "n_texts": len(texts), "n_rules": len(rules),
        "max_unchanged_rule_score_difference": unchanged_diff,
        "input_sha256": {
            "texts": sha256(text_path), "rules": sha256(rule_path),
            "proposals": sha256(args.proposals),
        },
    }
    paths["manifest"].write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({name: str(path) for name, path in paths.items()}, indent=2))


if __name__ == "__main__":
    main()
