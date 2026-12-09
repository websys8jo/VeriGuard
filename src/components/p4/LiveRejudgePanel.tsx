"use client";

import { useEffect, useState } from "react";
import type { RuleNode } from "@/lib/rules/tree";

type JobStatus = "queued" | "running" | "completed" | "failed";

interface Metrics {
  n: number;
  positive_n: number;
  roc_auc: number | null;
  pr_auc: number | null;
  f1: number | null;
  cohen_kappa: number | null;
}

interface Flip {
  text_id: string;
  human_label: string;
  baseline_prediction: string;
  revised_prediction: string;
  baseline_prob: number;
  revised_prob: number;
  flip_status: "corrected" | "new_error";
}

interface RejudgeResult {
  status: "pilot" | "completed";
  source: "dna" | "jigsaw";
  split: "dev";
  rule_id: string;
  tau: number;
  threshold: number;
  baseline: Metrics;
  revised: Metrics;
  flip_counts: {
    corrected: number;
    new_error: number;
    still_correct: number;
    still_wrong: number;
  };
  flips: Flip[];
  new_candidate_judgments: number;
  excluded_text_ids: string[];
}

interface RejudgeJob {
  id: string;
  status: JobStatus;
  result: RejudgeResult | null;
  error: string | null;
  rule_id: string;
  revised_rule: string;
}

function metric(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(3) : "계산 불가";
}

async function responseJson(response: Response): Promise<Record<string, unknown>> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof body.error === "string" ? body.error : `요청 실패 (${response.status})`;
    throw new Error(message);
  }
  return body as Record<string, unknown>;
}

/** Only a dev experiment. Frozen test results elsewhere on P4 remain unchanged. */
export function LiveRejudgePanel({ rule, revisedRule, operatorToken }: {
  rule: RuleNode;
  revisedRule: string;
  operatorToken: string;
}) {
  const [limitTexts, setLimitTexts] = useState<"10" | "full">("10");
  const [submitting, setSubmitting] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<RejudgeJob | null>(null);
  const [submittedRule, setSubmittedRule] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [resumeId, setResumeId] = useState("");
  const storageKey = `veriguard:p4:job:${rule.id}`;

  useEffect(() => {
    try {
      const savedId = sessionStorage.getItem(storageKey);
      if (savedId) {
        // Restore a reference from external browser storage; never persist the administrator key.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setJobId(savedId);
        setResumeId(savedId);
      }
    } catch { /* Storage can be unavailable; manual recovery remains available. */ }
  }, [storageKey]);

  useEffect(() => {
    if (!jobId || !operatorToken) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const response = await fetch(`/api/p4/rejudge/${encodeURIComponent(jobId)}`, {
          headers: { Authorization: `Bearer ${operatorToken}` },
          cache: "no-store",
        });
        const body = await responseJson(response);
        if (cancelled) return;
        const nextJob = body.job as RejudgeJob;
        if (nextJob.rule_id !== rule.id) {
          setJobId(null);
          setError("선택한 규칙의 작업이 아닙니다. 해당 규칙을 선택한 후 다시 불러오세요.");
          return;
        }
        setJob(nextJob);
        setSubmittedRule(nextJob.revised_rule);
        setError(null);
        if (nextJob.status === "completed" || nextJob.status === "failed") {
          setJobId(null);
          return;
        }
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : "작업 상태를 확인하지 못했습니다.");
      }
      timer = setTimeout(poll, 3000);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [jobId, operatorToken, rule.id]);

  const run = async () => {
    if (rule.level !== "minor" || !operatorToken || !revisedRule.trim() ||
        revisedRule.trim() === rule.ruleText.trim() || jobId || submitting) return;
    setSubmitting(true);
    setError(null);
    setJob(null);
    try {
      const response = await fetch("/api/p4/rejudge", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${operatorToken}`,
        },
        body: JSON.stringify({
          source: rule.source,
          ruleId: rule.id,
          revisedRule: revisedRule.trim(),
          ...(limitTexts === "10" ? { limitTexts: 10 } : {}),
        }),
      });
      const body = await responseJson(response);
      setSubmittedRule(revisedRule.trim());
      setJob({ id: body.id as string, status: "queued", result: null, error: null, rule_id: rule.id, revised_rule: revisedRule.trim() });
      setJobId(body.id as string);
      setResumeId(body.id as string);
      try { sessionStorage.setItem(storageKey, body.id as string); } catch { /* Job ID is also visible below. */ }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "재판정을 요청하지 못했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  const result = job?.result;
  const changedSinceSubmission = Boolean(job && submittedRule !== revisedRule.trim());

  return (
    <section className="space-y-3 rounded-lg border border-accent/30 bg-neutral-50 p-3 text-xs dark:bg-neutral-900">
      <div>
        <h3 className="font-semibold">DGX 다시 판정 · dev 실험</h3>
        <p className="mt-1 text-neutral-500">
          수정 문장으로 유사도와 후보 규칙을 다시 계산한 뒤 팀 판정기를 실행합니다.
          위의 확정 test 결과와 별개이며, test 설정은 바꾸지 않습니다.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1">
          <span>범위</span>
          <select
            value={limitTexts}
            onChange={(event) => setLimitTexts(event.target.value as "10" | "full")}
            disabled={Boolean(jobId)}
            className="rounded border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          >
            <option value="10">시범 10건</option>
            <option value="full">dev 전체</option>
          </select>
        </label>
        <button
          type="button"
          onClick={() => void run()}
          disabled={rule.level !== "minor" || !operatorToken || !revisedRule.trim() ||
            revisedRule.trim() === rule.ruleText.trim() || Boolean(jobId) || submitting}
          className="rounded bg-accent px-3 py-1.5 font-medium text-white disabled:opacity-40"
        >
          {submitting ? "등록 중…" : jobId ? "DGX 계산 중…" : "다시 판정 실행"}
        </button>
      </div>
      {rule.level !== "minor" && <p className="text-amber-700">정책 문장에는 최하위 규칙만 사용할 수 있습니다.</p>}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {jobId && !operatorToken && <p className="text-neutral-500">저장된 작업이 있습니다. 위 관리자 키를 입력하면 상태와 결과를 다시 불러옵니다.</p>}
      <details>
        <summary className="cursor-pointer text-neutral-500">기존 작업 불러오기</summary>
        <div className="mt-2 flex gap-2">
          <input aria-label="기존 작업 ID" value={resumeId} onChange={(e) => setResumeId(e.target.value)} placeholder="작업 UUID" className="min-w-0 flex-1 rounded border bg-transparent px-2 py-1" />
          <button type="button" disabled={!operatorToken || submitting} className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => {
            const id = resumeId.trim();
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
              setError("올바른 작업 ID를 입력하세요.");
              return;
            }
            setError(null);
            setJob(null);
            setJobId(id);
            try { sessionStorage.setItem(storageKey, id); } catch { /* Recovery works without persistence. */ }
          }}>불러오기</button>
        </div>
      </details>

      {job && (
        <div aria-live="polite" className="space-y-2 rounded border border-neutral-200 bg-white p-2 dark:border-neutral-700 dark:bg-neutral-800">
          <p>작업 상태: <strong>{job.status === "queued" ? "대기" : job.status === "running" ? "계산 중" : job.status === "completed" ? "완료" : "실패"}</strong></p>
          <p className="break-all text-[10px] text-neutral-500">작업 ID: {job.id}</p>
          {changedSinceSubmission && <p className="text-amber-700">입력 문장이 제출 후 변경되었습니다. 아래 결과는 제출 당시 문장에 대한 것입니다.</p>}
          {job.status === "failed" && <p role="alert" className="text-red-600">{job.error ?? "DGX 작업이 실패했습니다."}</p>}
          {result && (
            <>
              <p className="font-medium">{result.status === "pilot" ? "시범 10건 결과 · 전체 성능으로 해석할 수 없음" : `dev 전체 ${result.baseline.n.toLocaleString("ko-KR")}건 결과`}</p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[320px] text-left">
                  <thead><tr><th className="p-1">지표</th><th className="p-1">수정 전</th><th className="p-1">수정 후</th></tr></thead>
                  <tbody>
                    <tr><td className="p-1">ROC-AUC</td><td className="p-1">{metric(result.baseline.roc_auc)}</td><td className="p-1">{metric(result.revised.roc_auc)}</td></tr>
                    <tr><td className="p-1">PR-AUC</td><td className="p-1">{metric(result.baseline.pr_auc)}</td><td className="p-1">{metric(result.revised.pr_auc)}</td></tr>
                    <tr><td className="p-1">F1</td><td className="p-1">{metric(result.baseline.f1)}</td><td className="p-1">{metric(result.revised.f1)}</td></tr>
                    <tr><td className="p-1">κ</td><td className="p-1">{metric(result.baseline.cohen_kappa)}</td><td className="p-1">{metric(result.revised.cohen_kappa)}</td></tr>
                  </tbody>
                </table>
              </div>
              <p>맞게 바뀐 글 <strong>{result.flip_counts.corrected}</strong>건 · 새로 틀린 글 <strong>{result.flip_counts.new_error}</strong>건</p>
              <p className="text-neutral-500">새로 계산한 후보 판정 {result.new_candidate_judgments}건 · 제외된 글 {result.excluded_text_ids.length}건 · τ={result.tau} · 판정 임계값={metric(result.threshold)}</p>
              {result.flips.length > 0 && (
                <details>
                  <summary className="cursor-pointer">판정이 뒤집힌 글 {result.flips.length}건 중 최대 20건 보기</summary>
                  <ul className="mt-1 max-h-44 space-y-1 overflow-y-auto">
                    {result.flips.slice(0, 20).map((flip) => (
                      <li key={flip.text_id} className="break-all border-t border-neutral-200 py-1 dark:border-neutral-700">
                        {flip.flip_status === "corrected" ? "✓ 맞게 바뀜" : "! 새 오판"} · {flip.text_id} · 확률 {metric(flip.baseline_prob)} → {metric(flip.revised_prob)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
