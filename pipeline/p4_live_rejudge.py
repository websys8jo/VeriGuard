"""Evaluate one edited leaf rule on the frozen P4 dev cohort.

The stored P1 similarity and P2 candidate probabilities are the baseline.
Only the edited rule's same-run similarity delta is applied to P1 scores;
only changed or newly retrieved candidate policies are run on the DGX GPU.
Test data is intentionally not available through this interactive path.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
P4 = ROOT / "shared_outputs/p4"
INPUTS = ROOT / "shared_inputs/rule_similarity"
REFERENCE = P4 / "reference_inputs"
from p4_candidates import dna_leaf_survivors  # noqa: E402


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def digest(path: Path) -> str:
    sha = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            sha.update(block)
    return sha.hexdigest()


def probability(value: str, key: tuple[str, str]) -> float:
    number = float(value)
    if not math.isfinite(number) or not 0 <= number <= 1:
        raise ValueError(f"Invalid candidate probability for {key}")
    return number


def eligible(rows: list[dict[str, str]]) -> list[dict[str, str]]:
    selected = [row for row in rows if row["bfs_passed"] == "true"]
    fallback = [row for row in rows if row["is_fallback"] == "true"]
    if selected and fallback:
        raise ValueError("BFS pass and fallback cannot coexist")
    if not selected and (len(fallback) != 1 or fallback[0]["candidate_rank"] != "1"):
        raise ValueError("Each text needs BFS pass or rank-one fallback")
    return selected or fallback


def winner(rows: list[dict[str, str]], scores: dict[tuple[str, str], float]):
    usable = eligible(rows)
    return max(usable, key=lambda row: (
        scores[(row["text_id"], row["rule_id"])], -int(row["candidate_rank"])
    ))


def load_baseline(source: str, frozen: dict):
    baseline_rows = [row for row in read_csv(ROOT / "shared_outputs/p2/judgments.csv")
                     if row["source"] == source and row["split"] == "dev"
                     and row["model_name"] == "team_shieldgemma_2b"
                     and row["condition"] == "default"]
    baseline = {row["text_id"]: row for row in baseline_rows}
    if not baseline or len(baseline) != len(baseline_rows):
        raise ValueError("Missing or duplicate P2 dev baseline")

    old_path = P4 / f"experiments/repo_{source}_candidates.csv"
    old_rows = [row for row in read_csv(old_path)
                if row["source"] == source and row["split"] == "dev"
                and row["text_id"] in baseline]
    old_by_text = defaultdict(list)
    for row in old_rows:
        old_by_text[row["text_id"]].append(row)
    if set(old_by_text) != set(baseline):
        raise ValueError("P1 candidates and P2 baseline cover different texts")

    original_path = REFERENCE / f"judgments_{source}_b_default_dev_candidates.csv"
    original = {}
    for row in read_csv(original_path):
        if row["source"] != source or row["split"] != "dev":
            raise ValueError("Wrong source or split in original candidate scores")
        if row["model_name"] != "team_shieldgemma_2b" or row["condition"] != "default":
            raise ValueError("Original scores must use team B default")
        key = (row["text_id"], row["rule_id"])
        if key in original:
            raise ValueError(f"Duplicate original candidate: {key}")
        original[key] = probability(row["violation_prob"], key)
    for text_id, rows in old_by_text.items():
        for row in rows:
            if (text_id, row["rule_id"]) not in original:
                raise ValueError(f"Missing original candidate: {text_id}/{row['rule_id']}")
        selected = winner(rows, original)
        row = baseline[text_id]
        if (selected["rule_id"] != row["rule_id"] or
                abs(original[(text_id, selected["rule_id"])] - float(row["violation_prob"])) > 1e-5):
            raise ValueError(f"Original candidate scores do not reproduce P2: {text_id}")

    excluded = set(frozen["dna_dev_overlength_exclusions"] if source == "dna"
                   else frozen["jigsaw_dev_example_exclusions"])
    return baseline, original, excluded, old_path, original_path


def load_similarity(source: str, texts: list[dict], rules: list[dict]):
    path = ROOT / f"data/processed/{source}_similarity.csv"
    ids = {row["id"] for row in texts}
    rule_ids = {row["id"] for row in rules if source == "dna" or row["level"] == "minor"}
    scores = defaultdict(dict)
    for row in read_csv(path):
        text_id, rule_id = row["text_id"], row["rule_id"]
        if text_id not in ids or rule_id not in rule_ids:
            continue
        if rule_id in scores[text_id]:
            raise ValueError(f"Duplicate stored similarity: {text_id}/{rule_id}")
        value = float(row["similarity"])
        if not math.isfinite(value):
            raise ValueError(f"Nonfinite stored similarity: {text_id}/{rule_id}")
        scores[text_id][rule_id] = value
    if set(scores) != ids or any(set(row) != rule_ids for row in scores.values()):
        raise ValueError("Incomplete stored P1 similarity matrix")
    return scores, path


def anchored_delta(source: str, texts: list[dict], rules: list[dict],
                   stored: dict, rule_id: str, new_text: str):
    import numpy as np
    from sentence_transformers import SentenceTransformer

    encoder = SentenceTransformer("sentence-transformers/all-roberta-large-v1", device="cuda")
    if source == "dna":
        sentences = [f"Context: {row['context']}\nText: {row['raw_text']}"
                     if row["context"].strip() else row["raw_text"] for row in texts]
        text_batch, rule_batch = 16, 32
        active = rules
    else:
        sentences = [row["context"] + "\n" + row["raw_text"] for row in texts]
        text_batch, rule_batch = 64, 32
        active = [row for row in rules if row["level"] == "minor"]
    text_vec = encoder.encode(sentences, batch_size=text_batch,
                              normalize_embeddings=True, convert_to_numpy=True)
    old_rule_vec = encoder.encode([row["rule_text"] for row in active],
                                  batch_size=rule_batch, normalize_embeddings=True,
                                  convert_to_numpy=True)
    revised_rule_vec = encoder.encode(
        [new_text if row["id"] == rule_id else row["rule_text"] for row in active],
        batch_size=rule_batch, normalize_embeddings=True, convert_to_numpy=True,
    )
    replay = (text_vec @ old_rule_vec.T).clip(-1, 1)
    revised = (text_vec @ revised_rule_vec.T).clip(-1, 1)
    rule_ids = [row["id"] for row in active]
    col = rule_ids.index(rule_id)
    deviations = np.asarray([
        abs(stored[text["id"]][rid] - float(replay[i, j]))
        for i, text in enumerate(texts) for j, rid in enumerate(rule_ids)
    ])
    max_deviation = float(deviations.max())
    if max_deviation >= 0.01:
        raise ValueError(f"P1 replay drift too large: {max_deviation:.6f}")
    delta = {row["id"]: float(revised[i, col] - replay[i, col])
             for i, row in enumerate(texts)}
    return delta, {"model": "sentence-transformers/all-roberta-large-v1",
                   "method": "stored_P1_plus_same_run_rule_delta",
                   "replay_mean_abs": float(deviations.mean()),
                   "replay_max_abs": max_deviation,
                   "text_batch_size": text_batch, "rule_batch_size": rule_batch}


def make_candidates(source: str, ids: set[str], rules: list[dict], stored: dict,
                    delta: dict[str, float], rule_id: str, tau: float):
    leaf_ids = {row["id"] for row in rules if row["level"] == "minor"}
    by_text = {}
    for text_id in sorted(ids):
        scores = dict(stored[text_id])
        scores[rule_id] += delta[text_id]
        top = sorted(leaf_ids, key=lambda rid: (-scores[rid], rid))[:5]
        passed = (dna_leaf_survivors(scores, rules, tau) if source == "dna"
                  else {rid for rid in leaf_ids if scores[rid] >= tau})
        chosen = passed.intersection(top)
        by_text[text_id] = [
            {"text_id": text_id, "rule_id": rid, "candidate_rank": str(rank),
             "similarity": scores[rid], "bfs_passed": str(rid in chosen).lower(),
             "is_fallback": str(not chosen and rank == 1).lower()}
            for rank, rid in enumerate(top, 1)
        ]
    return by_text


def metrics(labels: list[int], probabilities: list[float], threshold: float):
    from sklearn.metrics import average_precision_score, cohen_kappa_score, f1_score, roc_auc_score

    predicted = [int(value >= threshold) for value in probabilities]
    if len(set(labels)) != 2:
        return {"n": len(labels), "positive_n": sum(labels), "roc_auc": None,
                "pr_auc": None, "f1": float(f1_score(labels, predicted, zero_division=0)),
                "cohen_kappa": None}
    return {"n": len(labels), "positive_n": sum(labels),
            "roc_auc": float(roc_auc_score(labels, probabilities)),
            "pr_auc": float(average_precision_score(labels, probabilities)),
            "f1": float(f1_score(labels, predicted, zero_division=0)),
            "cohen_kappa": float(cohen_kappa_score(labels, predicted))}


def run(source: str, rule_id: str, revised_rule: str, output_dir: Path,
        dry_run: bool = False, limit_texts: int | None = None):
    if output_dir.exists() and any(output_dir.iterdir()):
        raise ValueError("Output directory must be new or empty")
    frozen = json.loads((P4 / "dev_frozen_configuration.json").read_text(encoding="utf-8"))
    tau = float(frozen["tau_by_source"][source])
    threshold = float(frozen["thresholds_by_source"][source])
    texts = read_csv(INPUTS / f"{source}_texts.csv")
    rules = read_csv(INPUTS / f"{source}_rules.csv")
    rule_by_id = {row["id"]: row for row in rules}
    if rule_id not in rule_by_id or rule_by_id[rule_id]["level"] != "minor":
        raise ValueError("Only an existing leaf rule of the selected source may be edited")
    if (not revised_rule.strip() or len(revised_rule) > 4000 or
            revised_rule == rule_by_id[rule_id]["rule_text"]):
        raise ValueError("Revised rule must be nonempty, changed and at most 4000 characters")
    split_map = {row["text_id"]: row["split"] for row in read_csv(INPUTS / "splits.csv")
                 if row["source"] == source}
    if (set(row["id"] for row in texts) != set(split_map) or
            any(row["split"] != split_map[row["id"]] for row in texts)):
        raise ValueError("Text IDs disagree with the frozen split table")
    baseline, original, exclusions, old_path, original_path = load_baseline(source, frozen)
    if any(split_map[text_id] != "dev" for text_id in baseline):
        raise ValueError("P2 dev baseline contains non-dev text IDs")
    stored, similarity_path = load_similarity(source, texts, rules)
    original_candidates = make_candidates(
        source, set(baseline), rules, stored,
        {text_id: 0.0 for text_id in baseline}, rule_id, tau,
    )
    reference_candidates = defaultdict(list)
    for row in read_csv(old_path):
        if row["source"] == source and row["split"] == "dev" and row["text_id"] in baseline:
            reference_candidates[row["text_id"]].append(row)
    for text_id, generated in original_candidates.items():
        reference = sorted(reference_candidates[text_id], key=lambda row: int(row["candidate_rank"]))
        for actual, expected in zip(generated, reference, strict=True):
            if any(actual[name] != expected[name]
                   for name in ("rule_id", "candidate_rank", "bfs_passed", "is_fallback")):
                raise ValueError(f"P1 candidate replay differs for {text_id}")
    if dry_run:
        return {"status": "validated", "source": source, "split": "dev",
                "baseline_texts": len(baseline), "excluded_texts": len(exclusions),
                "original_candidate_scores": len(original), "tau": tau,
                "threshold": threshold}
    sys.path.insert(0, str(ROOT / "shared_outputs/shieldgemma"))
    import team_judge
    cohort = set(baseline) - exclusions
    if limit_texts is not None:
        if limit_texts < 1:
            raise ValueError("limit_texts must be positive")
        cohort = set(sorted(cohort)[:limit_texts])
    delta, replay = anchored_delta(source, texts, rules, stored, rule_id, revised_rule)
    new_candidates = make_candidates(source, cohort, rules, stored, delta, rule_id, tau)
    text_by_id = {row["id"]: row for row in texts}
    examples = json.loads((REFERENCE / "b_examples_variants.json").read_text(encoding="utf-8"))
    missing = {row["rule_id"] for rows in new_candidates.values() for row in eligible(rows)
               if row["rule_id"] not in examples}
    if missing:
        raise ValueError(f"B examples missing for candidate rules: {sorted(missing)}")
    from transformers import AutoTokenizer
    tokenizer = AutoTokenizer.from_pretrained(team_judge.MODEL_ID)
    jobs = []
    overlength = set()
    for text_id, rows in new_candidates.items():
        text = text_by_id[text_id]
        for candidate in eligible(rows):
            rid = candidate["rule_id"]
            key = (text_id, rid)
            if rid != rule_id and key in original:
                continue
            policy_text = revised_rule if rid == rule_id else rule_by_id[rid]["rule_text"]
            policy = team_judge.policies(
                policy_text, {**examples[rid], "revised_rule": policy_text}
            )[1]
            row = SimpleNamespace(text_id=text_id, source=source, split="dev", rule_id=rid,
                                  context=text["context"], raw_text=text["raw_text"],
                                  human_label=baseline[text_id]["human_label"])
            try:
                team_judge.build_prompts(tokenizer, row, (policy,))
            except ValueError as exc:
                if "exceeds" not in str(exc):
                    raise
                overlength.add(text_id)
            jobs.append((row, (policy,)))
    if overlength:
        jobs = [(row, policy) for row, policy in jobs if row.text_id not in overlength]
        for text_id in overlength:
            del new_candidates[text_id]
    if not new_candidates:
        raise ValueError("No dev texts remain after length checks")
    output_dir.mkdir(parents=True, exist_ok=True)
    new_scores = {}
    if jobs:
        score_path = output_dir / "new_candidate_scores.csv"
        team_judge.run(jobs, score_path, "main", ("default",))
        for row in read_csv(score_path):
            key = (row["text_id"], row["rule_id"])
            if key in new_scores:
                raise ValueError(f"Duplicate new score: {key}")
            new_scores[key] = probability(row["violation_prob"], key)
    all_scores = {**original, **new_scores}
    paired = []
    for text_id, rows in sorted(new_candidates.items()):
        selected = winner(rows, all_scores)
        old = baseline[text_id]
        old_p = float(old["violation_prob"])
        new_p = all_scores[(text_id, selected["rule_id"])]
        label = old["human_label"]
        before_ok = (old_p >= threshold) == (label == "violation")
        after_ok = (new_p >= threshold) == (label == "violation")
        change = ("corrected" if not before_ok and after_ok else
                  "new_error" if before_ok and not after_ok else
                  "still_correct" if before_ok else "still_wrong")
        paired.append({"text_id": text_id, "source": source, "split": "dev",
                       "human_label": label, "baseline_rule_id": old["rule_id"],
                       "revised_rule_id": selected["rule_id"],
                       "baseline_prob": old_p, "revised_prob": new_p,
                       "baseline_prediction": "violation" if old_p >= threshold else "normal",
                       "revised_prediction": "violation" if new_p >= threshold else "normal",
                       "flip_status": change})
    labels = [int(row["human_label"] == "violation") for row in paired]
    before = [row["baseline_prob"] for row in paired]
    after = [row["revised_prob"] for row in paired]
    summary = {
        "status": "pilot" if limit_texts is not None else "completed",
        "source": source, "split": "dev", "rule_id": rule_id,
        "tau": tau, "threshold": threshold,
        "baseline": metrics(labels, before, threshold),
        "revised": metrics(labels, after, threshold),
        "flip_counts": {status: sum(row["flip_status"] == status for row in paired)
                        for status in ("corrected", "new_error", "still_correct", "still_wrong")},
        "flips": [row for row in paired if row["flip_status"] in ("corrected", "new_error")],
        "new_candidate_judgments": len(new_scores),
        "excluded_text_ids": sorted(exclusions & set(baseline) | overlength),
        "replay": replay,
        "input_sha256": {str(path.relative_to(ROOT)).replace("\\", "/"): digest(path)
                         for path in (INPUTS / f"{source}_texts.csv",
                                      INPUTS / f"{source}_rules.csv",
                                      similarity_path, old_path, original_path,
                                      REFERENCE / "b_examples_variants.json")},
    }
    with (output_dir / "paired_results.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(paired[0]))
        writer.writeheader()
        writer.writerows(paired)
    (output_dir / "result.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n",
                                              encoding="utf-8")
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--rule-id", required=True)
    parser.add_argument("--revised-rule-file", type=Path, required=True,
                        help="UTF-8 file containing one proposed English policy sentence")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--limit-texts", type=int, help="Pilot only; no full-cohort metrics")
    args = parser.parse_args()
    revised = args.revised_rule_file.read_text(encoding="utf-8").strip()
    result = run(args.source, args.rule_id, revised, args.output_dir,
                 dry_run=args.dry_run, limit_texts=args.limit_texts)
    print(json.dumps({key: value for key, value in result.items() if key != "flips"},
                     ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
