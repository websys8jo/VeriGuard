"""Prepare a reproducible P4 review list from frozen P2/P3 results.

This script does not select a revision or inspect test performance. It only
organizes dev diagnoses and records the baseline used for later comparisons.
"""

from __future__ import annotations

import csv
import hashlib
import json
from collections import Counter
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
P3 = ROOT / "shared_outputs" / "p3"
P2 = ROOT / "shared_outputs" / "p2"
OUT = ROOT / "shared_outputs" / "p4"


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def file_digest(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    summary_path = P3 / "p3_rule_summary_team_judge.csv"
    diagnosis_path = P3 / "diagnosis_team_judge.csv"
    judgment_path = P2 / "judgments.csv"
    metrics_path = P2 / "metrics.csv"
    rule_paths = {
        source: ROOT / "data" / "processed" / f"{source}_rules.csv"
        for source in ("dna", "jigsaw")
    }
    p1_paths = {
        source: ROOT / "shared_outputs" / "p1_candidates" / f"p2_candidates_{source}.csv"
        for source in ("dna", "jigsaw")
    }
    inputs = [
        summary_path, diagnosis_path, judgment_path, metrics_path,
        *rule_paths.values(), *p1_paths.values(),
        ROOT / "data/processed/splits.csv",
        ROOT / "shared_outputs/p1_candidates/p2_shieldgemma_bfs_dna.csv",
        ROOT / "shared_outputs/p1_candidates/jigsaw_id_mapping.csv",
        ROOT / "shared_outputs/shieldgemma/team_judge.py",
        ROOT / "shared_outputs/shieldgemma/shieldgemma_run_config.json",
        ROOT / "shared_outputs/p4/reference_inputs/b_examples_variants.json",
        ROOT / "shared_outputs/p4/reference_inputs/b_example_dev_ids.csv",
    ]
    for path in inputs:
        if not path.is_file():
            raise FileNotFoundError(path)

    summary = read_csv(summary_path)
    diagnoses = read_csv(diagnosis_path)
    judgments = read_csv(judgment_path)
    metrics = read_csv(metrics_path)
    rules = {
        (source, row["id"]): row
        for source, path in rule_paths.items()
        for row in read_csv(path)
    }

    if any(row["split"] != "dev" for row in diagnoses):
        raise ValueError("P3 diagnosis must contain dev rows only")
    if len({row["text_id"] for row in diagnoses}) != len(diagnoses):
        raise ValueError("P3 diagnosis contains duplicate text IDs")
    diagnosis_counts = Counter(
        (row["source"], row["gold_rule_id"])
        for row in diagnoses
        if row["cause_code"] == "3"
    )

    candidates = []
    for row in summary:
        # The P3 summary also contains middle-category aggregates. Those
        # overlap with the leaf rows and are not editable policy units.
        if row["level"] != "rule" or int(row["cause3"]) == 0:
            continue
        key = (row["source"], row["gold_rule_id"])
        rule = rules.get(key)
        if rule is None or rule["level"] != "minor":
            raise ValueError(f"P3 leaf rule is missing from processed rules: {key}")
        if diagnosis_counts[key] != int(row["cause3"]):
            raise ValueError(f"P3 cause3 count differs for {key}")
        candidates.append({
            "source": row["source"],
            "rule_id": row["gold_rule_id"],
            "rule_name": row["name"],
            "rule_text": rule["rule_text"],
            "n_dev": row["n_dev"],
            "n_wrong": row["n_wrong"],
            "n_rule_sentence_issue": row["cause3"],
            "rule_sentence_issue_rate": round(
                int(row["cause3"]) / int(row["n_dev"]), 6
            ),
            "representative_text_ids": row["example_ids_cause3"],
            "status": "review_pending",
        })

    candidates.sort(
        key=lambda row: (-int(row["n_rule_sentence_issue"]), row["source"], row["rule_id"])
    )
    OUT.mkdir(parents=True, exist_ok=True)
    candidate_path = OUT / "rule_candidates.csv"
    with candidate_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(candidates[0]))
        writer.writeheader()
        writer.writerows(candidates)

    proposals_path = OUT / "revision_proposals.json"
    proposals = json.loads(proposals_path.read_text(encoding="utf-8"))
    if len({item["rule_id"] for item in proposals}) != len(proposals):
        raise ValueError("P4 proposals contain duplicate rule IDs")
    candidate_by_id = {row["rule_id"]: row for row in candidates}
    proposal_rows = []
    for item in proposals:
        candidate = candidate_by_id.get(item["rule_id"])
        if candidate is None or candidate["source"] != item["source"]:
            raise ValueError(f"P4 proposal lacks a P3 leaf-rule issue: {item['rule_id']}")
        evidence = set(item["evidence_text_ids"])
        valid_evidence = {
            row["text_id"] for row in diagnoses
            if row["source"] == item["source"]
            and row["gold_rule_id"] == item["rule_id"]
        }
        if not evidence <= valid_evidence:
            raise ValueError(f"P4 proposal has unknown P3 evidence: {item['rule_id']}")
        proposal_rows.append({
            "source": item["source"],
            "rule_id": item["rule_id"],
            "original_rule": candidate["rule_text"],
            "revised_rule": item["revised_rule"],
            "p3_rule_sentence_issue_n": candidate["n_rule_sentence_issue"],
            "evidence_text_ids": ";".join(item["evidence_text_ids"]),
            "problem": item["problem"],
            "hypothesis": item["hypothesis"],
            "risk": item["risk"],
            "status": item["status"],
        })
    proposal_csv = OUT / "rule_revisions_draft.csv"
    with proposal_csv.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(proposal_rows[0]))
        writer.writeheader()
        writer.writerows(proposal_rows)

    team_rows = [
        row for row in judgments
        if row["model_name"] == "team_shieldgemma_2b" and row["condition"] == "default"
    ]
    team_counts = Counter((row["source"], row["split"]) for row in team_rows)
    if len({(row["text_id"], row["source"], row["split"]) for row in team_rows}) != len(team_rows):
        raise ValueError("P2 team default contains duplicate text/source/split rows")
    thresholds = {
        row["source"]: float(row["threshold"])
        for row in metrics
        if row["model_name"] == "team_shieldgemma_2b"
    }
    if set(thresholds) != {"dna", "jigsaw"}:
        raise ValueError("Expected DNA and Jigsaw team thresholds")
    taus = {
        source: sorted({float(row["tau"]) for row in read_csv(path)})
        for source, path in p1_paths.items()
    }
    if any(len(values) != 1 for values in taus.values()):
        raise ValueError(f"P1 candidates contain multiple tau values: {taus}")
    manifest = {
        "purpose": "P4 baseline; dev-only selection, frozen test evaluation after selection",
        "model_name": "team_shieldgemma_2b",
        "condition": "default",
        "thresholds_by_source": thresholds,
        "p1_tau_by_source": {source: values[0] for source, values in taus.items()},
        "team_default_rows_by_source_split": {
            f"{source}:{split}": count
            for (source, split), count in sorted(team_counts.items())
        },
        "p3_dev_diagnoses": len(diagnoses),
        "candidate_leaf_rules": len(candidates),
        "inputs_sha256": {path.relative_to(ROOT).as_posix(): file_digest(path) for path in inputs},
    }
    (OUT / "baseline_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Wrote {candidate_path.relative_to(ROOT)}: {len(candidates)} rules")
    print(f"Wrote {proposal_csv.relative_to(ROOT)}: {len(proposal_rows)} draft revisions")
    print(f"Team default cohort: {dict(sorted(team_counts.items()))}")


if __name__ == "__main__":
    main()
