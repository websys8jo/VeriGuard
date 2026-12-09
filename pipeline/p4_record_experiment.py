"""Record every choice and input version used by a P4 dev experiment."""

from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("dna", "jigsaw"), required=True)
    parser.add_argument("--revision-id", required=True)
    parser.add_argument("--exclusions", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.exclusions is not None and not args.exclusions.is_absolute():
        args.exclusions = ROOT / args.exclusions
    if args.output.exists():
        parser.error(f"Output exists: {args.output}")
    baseline = json.loads((ROOT / "shared_outputs/p4/baseline_manifest.json")
                          .read_text(encoding="utf-8"))
    model = json.loads((ROOT / "shared_outputs/shieldgemma/shieldgemma_run_config.json")
                       .read_text(encoding="utf-8"))
    proposals = json.loads((ROOT / "shared_outputs/p4/revision_proposals.json")
                           .read_text(encoding="utf-8"))
    paths = [
        ROOT / "shared_outputs/p2/judgments.csv",
        ROOT / "shared_outputs/p3/diagnosis_team_judge.csv",
        ROOT / f"shared_outputs/p4/experiments/repo_{args.source}_candidates.csv",
        ROOT / "shared_outputs/p4/reference_inputs/b_examples_variants.json",
        ROOT / "shared_outputs/p4/revision_proposals.json",
        ROOT / "shared_outputs/shieldgemma/team_judge.py",
        ROOT / f"shared_outputs/p4/experiments/revision_v1_{args.source}_rules.csv",
    ]
    if args.exclusions is not None:
        paths.append(args.exclusions)
    result = {
        "revision_id": args.revision_id,
        "source": args.source,
        "selection_split": "dev",
        "repository_commit": subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
        "baseline": "repository P1 candidates and P2 team default final probabilities",
        "treatment": "revised rule sentence only; candidate ranks, BFS/tau, examples and threshold frozen",
        "edited_rule_ids": sorted(item["rule_id"] for item in proposals
                                  if item["source"] == args.source),
        "team_prompt": "B: rule sentence plus two violation and two normal examples",
        "example_version": "shared_outputs/p4/reference_inputs/b_examples_variants.json",
        "model": model["model"],
        "precision": model["dtype"],
        "attention": model["attn_implementation"],
        "batch_size": model["batch_size"],
        "max_tokens": model["max_tokens"],
        "yes_token_id": model["yes_token_id"],
        "no_token_id": model["no_token_id"],
        "tau": baseline["p1_tau_by_source"][args.source],
        "threshold": baseline["thresholds_by_source"][args.source],
        "candidate_limit": 5 if args.source == "dna" else 2,
        "candidate_level": "minor",
        "priority": "highest violation probability among BFS-passed candidates; fallback top-1 minor",
        "overlength_exclusions": str(args.exclusions) if args.exclusions else None,
        "input_sha256": {path.relative_to(ROOT).as_posix(): sha256(path) for path in paths},
        "status": "dev experiment; final test unopened",
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n",
                           encoding="utf-8")
    print(args.output)


if __name__ == "__main__":
    main()
