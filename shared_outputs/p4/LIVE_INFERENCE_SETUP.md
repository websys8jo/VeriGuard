# P4 DGX live rejudgment setup

This is an optional **dev-only** interactive experiment. The frozen P4 test
results in `P4_RESULTS.md` remain separate. Do not choose a new rule or threshold
from test results. The web site must label a pilot result as a sample, not a
full-source metric.

## What is already reused

- `shared_inputs/rule_similarity/{dna,jigsaw}_{texts,rules}.csv` and `splits.csv`
- Stored P1 similarity (`data/processed/*_similarity.csv`)
- Original P2 candidate B probabilities in `reference_inputs/`
- Team B policy builder and ShieldGemma model in `shared_outputs/shieldgemma/team_judge.py`
- `dev_frozen_configuration.json`: tau, source-specific decision thresholds, and exclusions

The runner checks that original candidate probabilities reproduce every P2
dev default before evaluating an edit. It replays the P1 embedding recipe and
adds only the **same-run edited-rule similarity delta** to stored P1 scores.
It then rebuilds top-5/BFS, scores edited or newly eligible candidate policies
on the DGX, and compares identical dev text IDs. Model weights, B examples,
tau and label threshold stay fixed.

## Local validation before any database change

Run these from the repository root inside the existing DGX CUDA container.
`--dry-run` uses no GPU model and does not create the output directory.

```bash
python -c 'import json,pathlib; c=json.load(open("shared_outputs/p4/dev_frozen_configuration.json")); pathlib.Path("/tmp/p4-medical-rule.txt").write_text(c["selected_rule_edits"][0]["revised_rule"])'
python pipeline/p4_live_rejudge.py --source dna --rule-id dna_minor_038beda512 \
  --revised-rule-file /tmp/p4-medical-rule.txt \
  --output-dir /tmp/p4-medical-dry --dry-run
```

A GPU pilot uses `--limit-texts 10` and a new output directory. It produces
`new_candidate_scores.csv`, `paired_results.csv`, and `result.json`. Pilot
metrics may lack both label classes, so only full dev results are suitable for
source-level conclusions. A full dev run omits `--limit-texts`.

## Supabase queue

After reviewing the schema, apply `pipeline/sql/p4_inference_jobs.sql` in the
team Supabase project. Applying it changes the shared database; the SQL file
has not been applied by this repository. Only `service_role` can access the
table. No DGX HTTP endpoint or Tailscale Funnel is required.

Job request fields:

| Field | Value |
| --- | --- |
| `source` | `dna` or `jigsaw` |
| `split` | `dev` only |
| `rule_id` | existing leaf ID of that source |
| `revised_rule` | changed English policy sentence, max 4,000 characters |
| `limit_texts` | optional pilot size; omit for full dev |

The database generates `id` and starts `status=queued`. The worker writes
`running`, then `completed` with a JSON result or `failed` with an error. The
JSON result includes old/new metrics, corrected/new error counts and flip rows.

## DGX worker

Keep the Supabase service-role key in a DGX-only, mode-600 environment file.
Never commit it or send it through chat. The variable names are:

```text
P4_SUPABASE_URL=https://<project>.supabase.co
P4_SUPABASE_SERVICE_ROLE_KEY=<server-side secret>
P4_POLL_SECONDS=5
```

Use the already working NVIDIA PyTorch container with the clean repository
mounted at `/workspace`, the existing `.venv-dgx` mounted at
`/workspace/.venv-dgx`, and the Hugging Face cache mounted at `/hf-cache`.
Start `pipeline/p4_job_worker.py` with that venv Python. Run only **one** worker
per GPU; it uses a Linux file lock and processes one job at a time. Set Docker
restart policy to `unless-stopped` after the pilot succeeds, so the worker
starts again after a DGX reboot. Output logs and CSVs stay under ignored
`runtime/p4_inference_jobs/<job-id>/` on DGX.

After the table exists and the Vercel POST/GET routes have been deployed, an
operator can start the worker with the following command from the clean DGX
checkout. Create the private env file first and set permissions to `600`.

```bash
cd ~/VeriGuard-p4-runtime
docker run -d --name veriguard-p4-worker --restart unless-stopped --gpus all \
  --user "$(id -u):$(id -g)" \
  --env-file "$HOME/.config/veriguard/p4-worker.env" \
  -e HOME=/workspace -e HF_HOME=/hf-cache \
  -v "$PWD:/workspace" \
  -v "$HOME/VeriGuard/.venv-dgx:/workspace/.venv-dgx" \
  -v "$HOME/.cache/veriguard-hf:/hf-cache" \
  -w /workspace \
  --entrypoint /workspace/.venv-dgx/bin/python \
  nvcr.io/nvidia/pytorch:25.11-py3 pipeline/p4_job_worker.py
docker logs --tail 30 veriguard-p4-worker
```

Do not start this command until the database table exists; otherwise the
worker will retry the missing-table request continuously. Stop it with
`docker stop veriguard-p4-worker` when necessary.

## Vercel integration contract for the web teammate

The local implementation includes `POST /api/p4/rejudge` and
`GET /api/p4/rejudge/<job-id>`. Both require `Authorization: Bearer <operator
token>`. Vercel must set `P4_REJUDGE_TOKEN` as a **server-only** environment
variable of at least 32 characters. Generate a random token at deployment;
never use a `NEXT_PUBLIC_` name or put it in source. The operator enters it
at runtime in an admin-only UI control. The site already uses server-side
`SUPABASE_SERVICE_ROLE_KEY`; check that it is configured in Vercel, and do
not send its value through chat. The browser must never receive this DB key.

Example authenticated request body:

```json
{"source":"jigsaw","ruleId":"jigsaw_minor_677797f76c2c","revisedRule":"No Advertising: ...","limitTexts":10}
```

`limitTexts` may be omitted for full dev. POST returns HTTP 202 with `id` and
`status`. Poll GET with the same operator token. GET returns the job status,
failure message, or completed `result` JSON. The route checks that the rule
exists, belongs to the selected source, and is a leaf. It limits the queue to
five waiting/running jobs. The browser never calls DGX directly.

The P4 editor is connected to the API through `LiveRejudgePanel.tsx`. It offers
a 10-text pilot or the full dev cohort, shows queue progress, and displays
before/after AUC, PR-AUC, F1, kappa, corrected/new-error counts and changed
text IDs. The operator enters the web token at runtime; it is held in component
state and is not stored in source or browser storage. The latest main-branch
rule presets and frozen test comparison remain above the separate dev result.
The current `rule_revisions` save endpoint only stores text; saving a revision
must not be represented as completed GPU inference.
The previous test result remains a frozen offline comparison. No new DGX URL
or API key needs to be shared with Vercel in this queue design.

## Deployment status

These scripts, routes, UI and SQL schema are **local implementation files**
until reviewed and shared. The database schema, DGX worker and Vercel routes
have not yet been deployed. DNA and Jigsaw dry runs and 10-text GPU pilots
passed on the DGX; no web-to-DGX end-to-end job has run yet. No DGX endpoint
key is needed; the separate `P4_REJUDGE_TOKEN` protects the web route and must
be generated at deployment.
