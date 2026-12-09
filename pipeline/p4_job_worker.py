"""Poll Supabase for P4 dev rejudgment jobs and execute them on the DGX.

The service-role key stays on the DGX. This process never listens on a public
port; a Next.js Route Handler inserts jobs and reads their status.
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
JOBS = ROOT / "runtime/p4_inference_jobs"


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


class SupabaseJobs:
    def __init__(self, url: str, key: str):
        if not url.startswith("https://") or not key:
            raise ValueError("P4_SUPABASE_URL must be HTTPS and the service-role key must be set")
        self.base = url.rstrip("/") + "/rest/v1/p4_inference_jobs"
        self.key = key

    def request(self, method: str, query: str, payload: dict | None = None):
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        headers = {
            "apikey": self.key,
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Prefer": "return=representation",
        }
        # Legacy service_role keys are JWTs. New sb_secret_* keys are not;
        # passing them as Bearer tokens can trigger Invalid JWT at the gateway.
        if not self.key.startswith("sb_secret_"):
            headers["Authorization"] = "Bearer " + self.key
        request = urllib.request.Request(
            self.base + "?" + query, data=data, method=method, headers=headers,
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                body = response.read()
        except urllib.error.HTTPError as exc:
            message = exc.read().decode("utf-8", errors="replace")[:1000]
            raise RuntimeError(f"Supabase {method} failed ({exc.code}): {message}") from exc
        return json.loads(body) if body else []

    def claim(self, worker_id: str):
        queued = self.request(
            "GET", "status=eq.queued&order=created_at.asc&limit=1"
            "&select=id,source,split,rule_id,revised_rule,limit_texts"
        )
        if not queued:
            return None
        job = queued[0]
        job_id = str(uuid.UUID(job["id"]))
        query = urllib.parse.urlencode({"id": "eq." + job_id, "status": "eq.queued",
                                        "select": "id"})
        claimed = self.request("PATCH", query, {
            "status": "running", "worker_id": worker_id,
            "started_at": now(), "updated_at": now(),
        })
        return job if claimed else None

    def finish(self, job_id: str, status: str, **values):
        query = urllib.parse.urlencode({"id": "eq." + job_id, "status": "eq.running",
                                        "select": "id"})
        return self.request("PATCH", query, {
            "status": status, "finished_at": now(), "updated_at": now(), **values,
        })

    def fail_interrupted_jobs(self, worker_id: str):
        query = urllib.parse.urlencode({"status": "eq.running",
                                        "worker_id": "eq." + worker_id,
                                        "select": "id"})
        for job in self.request("GET", query):
            self.finish(job["id"], "failed",
                        error="DGX worker stopped before this job completed; submit a new job")


def execute(job: dict) -> dict:
    job_id = str(uuid.UUID(job["id"]))
    if job["source"] not in ("dna", "jigsaw") or job["split"] != "dev":
        raise ValueError("Live P4 jobs are restricted to DNA/Jigsaw dev")
    if not isinstance(job["revised_rule"], str) or len(job["revised_rule"]) > 4000:
        raise ValueError("Invalid revised rule")
    limit = job.get("limit_texts")
    if limit is not None and (not isinstance(limit, int) or not 1 <= limit <= 5000):
        raise ValueError("Invalid pilot text limit")
    job_dir = JOBS / job_id
    job_dir.mkdir(parents=True, exist_ok=False)
    rule_file = job_dir / "revised_rule.txt"
    rule_file.write_text(job["revised_rule"], encoding="utf-8")
    command = [
        sys.executable, str(ROOT / "pipeline/p4_live_rejudge.py"),
        "--source", job["source"], "--rule-id", job["rule_id"],
        "--revised-rule-file", str(rule_file),
        "--output-dir", str(job_dir / "result"),
    ]
    if limit is not None:
        command += ["--limit-texts", str(limit)]
    timeout_seconds = int(os.environ.get("P4_JOB_TIMEOUT_SECONDS", "3600"))
    if timeout_seconds < 1:
        raise ValueError("P4_JOB_TIMEOUT_SECONDS must be positive")
    with (job_dir / "worker.log").open("w", encoding="utf-8") as log:
        try:
            completed = subprocess.run(command, cwd=ROOT, stdout=log,
                                       stderr=subprocess.STDOUT, check=False,
                                       timeout=timeout_seconds)
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError(
                f"P4 inference exceeded {timeout_seconds} seconds and was stopped; submit a new job"
            ) from exc
    if completed.returncode:
        tail = (job_dir / "worker.log").read_text(encoding="utf-8", errors="replace")[-2000:]
        raise RuntimeError(f"P4 inference exited {completed.returncode}: {tail}")
    result = json.loads((job_dir / "result/result.json").read_text(encoding="utf-8"))
    result["job_id"] = job_id
    return result


def main() -> None:
    import fcntl  # DGX Linux: prevent two workers from sharing one GPU queue

    url = os.environ["P4_SUPABASE_URL"]
    key = os.environ["P4_SUPABASE_SERVICE_ROLE_KEY"]
    worker_id = os.environ.get("P4_WORKER_ID", socket.gethostname())
    poll_seconds = int(os.environ.get("P4_POLL_SECONDS", "5"))
    if poll_seconds < 1:
        raise ValueError("P4_POLL_SECONDS must be positive")
    JOBS.mkdir(parents=True, exist_ok=True)
    lock = (JOBS / "worker.lock").open("w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError as exc:
        raise RuntimeError("Another P4 worker is already running") from exc
    client = SupabaseJobs(url, key)
    client.fail_interrupted_jobs(worker_id)
    print(f"P4 worker started: {worker_id}", flush=True)
    while True:
        try:
            job = client.claim(worker_id)
            if job is None:
                time.sleep(poll_seconds)
                continue
            job_id = job["id"]
            print(f"Running P4 job {job_id}: {job['source']}/dev {job['rule_id']}", flush=True)
            try:
                result = execute(job)
                client.finish(job_id, "completed", result=result)
                print(f"Completed P4 job {job_id}", flush=True)
            except Exception as exc:
                client.finish(job_id, "failed", error=str(exc)[-2000:])
                print(f"Failed P4 job {job_id}: {exc}", file=sys.stderr, flush=True)
        except Exception as exc:
            print(f"P4 polling error: {exc}", file=sys.stderr, flush=True)
            time.sleep(poll_seconds)


if __name__ == "__main__":
    main()
