"""Record the P4 rule sentences and fixed P2 settings selected on dev only."""

from __future__ import annotations

import csv
import hashlib
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
P4 = ROOT / "shared_outputs/p4"
OUTPUT = P4 / "dev_frozen_configuration.json"


def digest(path: Path) -> str:
    sha = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            sha.update(block)
    return sha.hexdigest()


def read(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def main() -> None:
    if OUTPUT.exists():
        raise ValueError(f"Frozen config already exists: {OUTPUT}")
    dna_proposals = P4 / "revision_proposals_v5_dna_pair.json"
    jigsaw_proposals = P4 / "revision_proposals.json"
    dna = json.loads(dna_proposals.read_text(encoding="utf-8"))
    jigsaw = [item for item in json.loads(jigsaw_proposals.read_text(encoding="utf-8"))
              if item["rule_id"] == "jigsaw_minor_677797f76c2c"]
    edits = dna + jigsaw
    if len(edits) != 3 or len({item["rule_id"] for item in edits}) != 3:
        raise ValueError("Expected three distinct selected leaf rules")
    source_rules = {}
    for source in ("dna", "jigsaw"):
        source_rules[source] = {row["id"]: row for row in read(ROOT / f"data/processed/{source}_rules.csv")}
    for item in edits:
        if source_rules[item["source"]][item["rule_id"]]["level"] != "minor":
            raise ValueError("Selected rule is not a leaf")
    manifest = json.loads((P4 / "baseline_manifest.json").read_text(encoding="utf-8"))
    if digest(ROOT / "shared_outputs/p2/judgments.csv") != manifest["inputs_sha256"]["shared_outputs/p2/judgments.csv"]:
        raise ValueError("P2 baseline changed")
    source_paths = [
        ROOT / "shared_outputs/p2/judgments.csv",
        ROOT / "shared_outputs/p3/diagnosis_team_judge.csv",
        ROOT / "shared_outputs/shieldgemma/team_judge.py",
        P4 / "reference_inputs/b_examples_variants.json",
        P4 / "reference_inputs/judgments_dna_b_default_dev_candidates.csv",
        P4 / "reference_inputs/judgments_jigsaw_b_default_dev_candidates.csv",
        ROOT / "data/processed/dna_rules.csv",
        ROOT / "data/processed/jigsaw_rules.csv",
    ]
    config = {
        "decision_date": "2026-12-03",
        "selection_split": "dev",
        "test_evaluated": False,
        "scope": "three_rule_sentences_selected_from_fixed_retrieval_dev_experiment",
        "model": "team_shieldgemma_2b",
        "prompt_variant": "B_original_rule_plus_examples",
        "weights_changed": False,
        "default_aggregation": "max_probability_among_top5_BFS_tau_passed_else_rank1",
        "tau_by_source": manifest["p1_tau_by_source"],
        "thresholds_by_source": manifest["thresholds_by_source"],
        "dna_dev_overlength_exclusions": [row["text_id"] for row in read(P4 / "experiments/revision_v1_dna_dev_exclusions.csv")],
        "jigsaw_dev_example_exclusions": [row["text_id"] for row in read(P4 / "reference_inputs/b_example_dev_ids.csv") if row["source"] == "jigsaw"],
        "selected_rule_edits": [{"source": item["source"], "rule_id": item["rule_id"],
                                 "original_rule": source_rules[item["source"]][item["rule_id"]]["rule_text"],
                                 "revised_rule": item["revised_rule"],
                                 "p3_evidence_text_ids": item["evidence_text_ids"],
                                 "expected_benefit": item["hypothesis"],
                                 "known_risk": item["risk"]} for item in edits],
        "input_sha256": {str(path.relative_to(ROOT)).replace("\\", "/"): digest(path) for path in source_paths},
        "limitations": ["Full retrieval effect uses anchored similarity deltas and is exploratory.",
                        "P2 test candidate-level original scores are not available; exact test comparison is pending."],
    }
    OUTPUT.write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUTPUT} with {len(edits)} dev-selected rule sentences; test not evaluated")


if __name__ == "__main__":
    main()
