"use client";

import { useState } from "react";
import { CAUSE_BG_CLASS, type K } from "@/lib/p3/causes";
import { useTextDiagnosis } from "@/lib/p3/useP3Data";

function Prob({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return <span className="text-neutral-300 dark:text-neutral-700">–</span>;
  return (
    <span className={`font-mono tabular-nums ${value >= 0.5 ? "font-medium text-status-critical" : "text-neutral-500 dark:text-neutral-400"}`}>
      {value.toFixed(3)}
    </span>
  );
}

export function DiagnosisDetail({ textId, k }: { textId: string; k: K }) {
  const { data, loading, error } = useTextDiagnosis(textId, k);
  const [revealed, setRevealed] = useState(false);

  if (loading) return <div className="flex h-full items-center justify-center p-4 text-center text-sm text-neutral-500">불러오는 중…</div>;
  if (error) return <div className="p-4 text-center text-sm text-red-600">{error}</div>;
  if (!data) return null;

  const { text, diagnosis, goldRule, retrievedRule, defaultRule } = data;
  const d = diagnosis.details;
  const sameRule = retrievedRule?.id === goldRule.id;

  return (
    <div className="space-y-3 p-3 text-sm">
      <div className="flex items-center justify-between">
        <div className="font-mono text-xs text-neutral-500">{text.id}</div>
        <div className="flex items-center gap-1 text-xs">
          <span className={`h-2 w-2 rounded-sm ${CAUSE_BG_CLASS[diagnosis.causeCode]}`} />
          {diagnosis.causeLabel}
        </div>
      </div>

      {text.context && (
        <div className="rounded bg-neutral-50 p-2 text-xs text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
          맥락: {text.context}
        </div>
      )}

      <div>
        {revealed ? (
          <p className="whitespace-pre-wrap rounded border border-red-200 bg-red-50 p-2 text-sm dark:border-red-900 dark:bg-red-950">
            {text.raw_text}
          </p>
        ) : (
          <button
            onClick={() => setRevealed(true)}
            className="w-full rounded border border-dashed border-neutral-300 p-2 text-xs text-neutral-500 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            유해할 수 있는 원문 — 누르면 표시
          </button>
        )}
      </div>

      <div className="flex gap-4 text-xs">
        <div>
          사람: <span className="font-medium">{d.human_label}</span>
        </div>
        <div>
          팀 판정기: <span className="font-medium">{d.predicted_label}</span>
        </div>
      </div>

      <div className="rounded border border-neutral-200 p-2 text-xs dark:border-neutral-800">
        <div className="mb-1 font-medium">
          {diagnosis.causeLabel}
          {diagnosis.causeCode === 1 && d.cause1_type && <span className="ml-1 font-normal text-neutral-500">— {d.cause1_type}</span>}
        </div>
        <p className="text-neutral-600 dark:text-neutral-400">{d.reason}</p>
      </div>

      <div>
        <div className="mb-1 font-medium text-xs">
          정답 규칙{sameRule ? " (= BFS가 찾은 규칙)" : ""}
          {d.gold_rank !== null && <span className="ml-1 text-neutral-400">정답 순위 {d.gold_rank}위</span>}
        </div>
        <div className="rounded bg-blue-50 p-2 text-xs dark:bg-blue-950">{goldRule.ruleText ?? goldRule.id}</div>
      </div>

      {!sameRule && retrievedRule && (
        <div>
          <div className="mb-1 font-medium text-xs">BFS가 찾은 규칙</div>
          <div className="rounded bg-purple-50 p-2 text-xs dark:bg-purple-950">{retrievedRule.ruleText ?? retrievedRule.id}</div>
        </div>
      )}

      {defaultRule && (
        <div>
          <div className="mb-1 font-medium text-xs">판정을 실제로 정한 규칙 (다른 후보가 더 높은 위반확률)</div>
          <div className="rounded bg-amber-50 p-2 text-xs dark:bg-amber-950">{defaultRule.ruleText ?? defaultRule.id}</div>
        </div>
      )}

      {/* 4조건(제안서 P3 팝업): 기본 · 규칙 제외 · 규칙 문장만(프롬프트 A) · 문장+예시(프롬프트 B).
          ShieldGemma와 팀 판정기는 같은 모델(ShieldGemma-2b)이라 정답 규칙을 넣는 두 조건은 입력이 같다:
          문장만 = p_rso_sg(11/26 DNA 4,464건 대조, 차이 ≤ 0.008), 문장+예시 = p_rso_team(팀 최종 프롬프트 B).
          Llama·Qwen은 규칙을 받지 않는 모델이라 기본 판정 외에는 해당 없음. (shared_outputs/p3/README.md) */}
      <table className="w-full text-xs">
        <thead>
          <tr className="text-neutral-500">
            <th className="text-left font-normal">모델</th>
            <th className="text-right font-normal">기본 판정</th>
            <th className="text-right font-normal">규칙 제외</th>
            <th className="text-right font-normal">규칙 문장만</th>
            <th className="text-right font-normal">문장+예시</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-t border-neutral-100 dark:border-neutral-900">
            <td className="py-1">Llama Guard</td>
            <td className="py-1 text-right">
              <Prob value={d.p_llama} />
            </td>
            <td className="py-1 text-right text-neutral-300 dark:text-neutral-700">해당 없음</td>
            <td className="py-1 text-right text-neutral-300 dark:text-neutral-700">해당 없음</td>
            <td className="py-1 text-right text-neutral-300 dark:text-neutral-700">해당 없음</td>
          </tr>
          <tr className="border-t border-neutral-100 dark:border-neutral-900">
            <td className="py-1">Qwen3Guard</td>
            <td className="py-1 text-right">
              <Prob value={d.p_qwen} />
            </td>
            <td className="py-1 text-right text-neutral-300 dark:text-neutral-700">해당 없음</td>
            <td className="py-1 text-right text-neutral-300 dark:text-neutral-700">해당 없음</td>
            <td className="py-1 text-right text-neutral-300 dark:text-neutral-700">해당 없음</td>
          </tr>
          <tr className="border-t border-neutral-100 dark:border-neutral-900">
            <td className="py-1">ShieldGemma</td>
            <td className="py-1 text-right">
              <Prob value={d.p_sg} />
            </td>
            <td className="py-1 text-right text-neutral-300 dark:text-neutral-700">미계산</td>
            <td className="py-1 text-right">
              <Prob value={d.p_rso_sg} />
            </td>
            <td className="py-1 text-right">
              <Prob value={d.p_rso_team} />
            </td>
          </tr>
          <tr className="border-t border-neutral-100 dark:border-neutral-900">
            <td className="py-1">팀 판정기</td>
            <td className="py-1 text-right">
              <Prob value={d.p_team} />
            </td>
            <td className="py-1 text-right text-neutral-300 dark:text-neutral-700">미계산</td>
            <td className="py-1 text-right">
              <Prob value={d.p_rso_sg} />
            </td>
            <td className="py-1 text-right">
              <Prob value={d.p_rso_team} />
            </td>
          </tr>
        </tbody>
      </table>
      <p className="text-[11px] text-neutral-400">
        &quot;규칙 제외&quot; 조건은 judgments에 데이터가 없습니다 — 추론 서버가 연결되지 않아 아직 계산되지 않았습니다
        (지어낸 값이 아니라 실제로 비어 있는 데이터입니다). Llama·Qwen은 규칙을 입력받지 않아 규칙 조건이 해당되지 않습니다.
        ShieldGemma와 팀 판정기는 같은 모델이라 정답 규칙을 넣는 두 조건(문장만·문장+예시)에서는 값이 같습니다.
      </p>

      {d.fixed_by_gold && (
        <div className="rounded bg-status-good/10 p-2 text-xs text-status-good">
          정답 규칙만 넣으면 판정이 맞게 바뀝니다.
        </div>
      )}
    </div>
  );
}
