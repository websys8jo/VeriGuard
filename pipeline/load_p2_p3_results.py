"""Upsert P2/P3 shared_outputs CSVs into Supabase via the REST API (service_role key, bypasses RLS).

Usage: pipeline/.venv/Scripts/python.exe pipeline/load_p2_p3_results.py
"""
import json
import math
import os
from pathlib import Path

import pandas as pd
import requests
from dotenv import load_dotenv

load_dotenv(".env.local")

SUPABASE_URL = os.environ["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
SERVICE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]

HEADERS = {
    "apikey": SERVICE_KEY,
    "Authorization": f"Bearer {SERVICE_KEY}",
    "Content-Type": "application/json",
    "Prefer": "resolution=merge-duplicates",
}

JSON_COLUMNS = {"details", "examples"}


def clean(key, value):
    if isinstance(value, float) and math.isnan(value):
        return None
    if key in JSON_COLUMNS and isinstance(value, str):
        return json.loads(value)
    return value


def upsert(table: str, df: pd.DataFrame, batch_size: int = 500, on_conflict: str | None = None):
    """on_conflict names the unique/PK columns to upsert against (required for the
    merge-duplicates Prefer header to actually dedupe instead of plain-inserting;
    tables with only a bigserial id and no natural key, e.g. kappa_pairs, can't use
    this and must be loaded exactly once)."""
    records = [{k: clean(k, v) for k, v in row.items()} for row in df.to_dict(orient="records")]
    n_batches = math.ceil(len(records) / batch_size)
    url = f"{SUPABASE_URL}/rest/v1/{table}"
    if on_conflict:
        url += f"?on_conflict={on_conflict}"
    for i in range(n_batches):
        batch = records[i * batch_size : (i + 1) * batch_size]
        resp = requests.post(url, headers=HEADERS, json=batch, timeout=60)
        if resp.status_code not in (200, 201):
            raise RuntimeError(f"{table} batch {i}: HTTP {resp.status_code} {resp.text[:500]}")
        print(f"{table}: batch {i + 1}/{n_batches} ok ({len(batch)} rows)")


def metrics_long(metrics_df: pd.DataFrame) -> pd.DataFrame:
    """Melt the wide metrics.csv (one row per source/model) into metrics_cache's
    long shape (source, split, model_name, condition, metric_name, value, n).

    test_* columns go to split='test' (n=test_n); dev_applied_f1 (the F1 at the
    threshold actually applied, not dev_best_f1) goes to split='dev' (n=dev_n) so
    the stored dev number matches what the test-split metrics were computed under.
    `threshold` (dev-tuned, applied to test) rides along on the test split, since
    that's the cutoff the test_* numbers were computed under — P4's threshold
    explorer reads it as the "before" position on the slider.
    """
    rows = []
    for row in metrics_df.to_dict(orient="records"):
        model_name = "team_judge" if row["model_name"] == "team_shieldgemma_2b" else row["model_name"]
        base = {"source": row["source"], "model_name": model_name, "condition": "default"}
        for metric_name, value in [
            ("f1", row["test_f1"]),
            ("roc_auc", row["test_roc_auc"]),
            ("pr_auc", row["test_pr_auc_ap"]),
            ("cohens_kappa_human", row["test_human_kappa"]),
            ("threshold", row["threshold"]),
        ]:
            rows.append({**base, "split": "test", "metric_name": metric_name, "value": value, "n": row["test_n"]})
        rows.append(
            {**base, "split": "dev", "metric_name": "f1", "value": row["dev_applied_f1"], "n": row["dev_n"]}
        )
    return pd.DataFrame(rows)


def team_judge_judgments(judgments_df: pd.DataFrame) -> pd.DataFrame:
    """team_shieldgemma_2b in the CSV is the DB's 'team_judge'; keep only the
    judgments columns (drop source/human_label/response_llm/gold_rule_id/threshold/
    predicted_label, which the judgments table doesn't have)."""
    team = judgments_df[judgments_df["model_name"] == "team_shieldgemma_2b"].copy()
    team["model_name"] = "team_judge"
    return team[["text_id", "model_name", "condition", "rule_id", "violation_prob", "split"]]


def main():
    diagnoses_df = pd.read_csv(Path("shared_outputs/p3/diagnoses_db.csv"))
    upsert("diagnoses", diagnoses_df, on_conflict="text_id")

    # jigsaw_rules.csv has the major->minor hierarchy the P2/P3 result CSVs
    # reference (jigsaw_minor_*); the live DB only had 2 stale jigsaw_rule_*
    # placeholders from an earlier ID scheme, so judgments with jigsaw rule_ids
    # were failing their FK check until this loads.
    jigsaw_rules_df = pd.read_csv(Path("data/processed/jigsaw_rules.csv"))
    for level in ["major", "mid", "minor"]:
        level_df = jigsaw_rules_df[jigsaw_rules_df["level"] == level]
        if len(level_df):
            upsert("rules", level_df, on_conflict="id")

    metrics_df = pd.read_csv(Path("shared_outputs/p2/metrics.csv"))
    upsert("metrics_cache", metrics_long(metrics_df), on_conflict="source,split,model_name,condition,metric_name")

    judgments_df = pd.read_csv(Path("shared_outputs/p2/judgments.csv"))
    upsert("judgments", team_judge_judgments(judgments_df), on_conflict="text_id,model_name,condition,rule_id")

    # kappa_pairs has no natural unique key (only a bigserial id) -- only load it
    # if it's empty, otherwise re-running this script duplicates it.
    kappa_check = requests.get(
        f"{SUPABASE_URL}/rest/v1/kappa_pairs?select=id&limit=1", headers=HEADERS, timeout=30
    )
    if kappa_check.json() == []:
        kappa_df = pd.read_csv(Path("shared_outputs/p2/kappa_pairs.csv"))
        upsert("kappa_pairs", kappa_df)
    else:
        print("kappa_pairs: already has rows, skipping (no natural key to upsert against)")


if __name__ == "__main__":
    main()
