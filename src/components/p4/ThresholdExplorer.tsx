"use client";

import { useEffect, useState } from "react";
import { useThresholdCompare, useThresholdSweep, type ConfusionMetrics, type ThresholdCompareResponse } from "@/lib/p4/useP4Data";
import { AdjustedGlyph, AppliedGlyph, ChartLegend, SERIES, ThresholdCurve } from "./ThresholdCurve";

const COMPARE_DEBOUNCE_MS = 180;

function pct(v: number) {
  return `${(v * 100).toFixed(1)}%`;
}

/** Precision is undefined when nothing is predicted as a violation (tp+fp=0);
 * the API reports 0 there — show a dash rather than a misleading 0.0%. */
function hasValue(m: ConfusionMetrics, key: "precision" | "recall" | "f1") {
  return key !== "precision" || m.tp + m.fp > 0;
}
function metricText(m: ConfusionMetrics, key: "precision" | "recall" | "f1") {
  return hasValue(m, key) ? pct(m[key]) : "–";
}

/** Signed percentage-point delta, fixed width: "+3.2%p", "−0.4%p", "±0.0%p". */
function DeltaCell({ d }: { d: number }) {
  const pp = d * 100;
  const zero = Math.abs(pp) < 0.05;
  const cls = zero ? "text-neutral-400" : pp > 0 ? "text-status-good" : "text-status-critical";
  const sign = zero ? "±" : pp > 0 ? "+" : "−";
  return (
    <span className={`font-mono tabular-nums ${cls}`}>
      <span aria-hidden>{zero ? "" : pp > 0 ? "▲ " : "▼ "}</span>
      {sign}
      {Math.abs(pp).toFixed(1)}%p
    </span>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

type CompareState =
  | { kind: "ready"; data: ThresholdCompareResponse }
  | { kind: "pending"; stale: ThresholdCompareResponse | null }
  | { kind: "error"; message: string };

function isCorrect(predicted: boolean, human: "violation" | "normal") {
  return predicted === (human === "violation");
}

function MetricTable({ before, after, pending }: { before: ConfusionMetrics | null; after: ConfusionMetrics | null; pending: boolean }) {
  const cell = "px-2 py-3 text-right sm:px-4";
  return (
    <table className="w-full table-fixed text-sm">
      <colgroup>
        <col className="w-[30%]" />
        <col className="w-[22%]" />
        <col className="w-[22%]" />
        <col className="w-[26%]" />
      </colgroup>
      <thead>
        <tr className="border-b border-neutral-200 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          <th className="whitespace-nowrap px-2 py-2.5 text-left font-normal sm:px-4">지표</th>
          <th className="whitespace-nowrap px-2 py-2.5 text-right font-normal sm:px-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="hidden sm:inline-flex"><AppliedGlyph /></span>
              적용값
            </span>
          </th>
          <th className="whitespace-nowrap px-2 py-2.5 text-right font-normal sm:px-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="hidden sm:inline-flex"><AdjustedGlyph /></span>
              조정값
            </span>
          </th>
          <th className="whitespace-nowrap px-2 py-2.5 text-right font-normal sm:px-4">변화량</th>
        </tr>
      </thead>
      <tbody className={pending ? "opacity-45 transition-opacity" : "transition-opacity"}>
        {SERIES.map((s) => (
          <tr key={s.key} className="border-b border-neutral-100 last:border-0 dark:border-neutral-900">
            <td className="px-2 py-3 sm:px-4">
              <span className="inline-flex items-center gap-2 font-medium">
                <span className={`h-[3px] w-4 rounded-full ${s.bg}`} />
                {s.label}
              </span>
            </td>
            <td className={`${cell} font-mono text-[15px] tabular-nums text-neutral-500`}>{before ? metricText(before, s.key) : "–"}</td>
            <td className={`${cell} font-mono text-[17px] font-medium tabular-nums`}>{after ? metricText(after, s.key) : "–"}</td>
            <td className={cell}>{before && after && hasValue(before, s.key) && hasValue(after, s.key) ? (
                <DeltaCell d={after[s.key] - before[s.key]} />
              ) : (
                <span className="text-neutral-300 dark:text-neutral-600">–</span>
              )}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CountTile({ label, value, tone, pending }: { label: string; value: number | null; tone: "good" | "bad"; pending: boolean }) {
  return (
    <div className="rounded-xl border border-neutral-200 px-4 py-3.5 dark:border-neutral-800">
      <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
        <span className={`h-1.5 w-1.5 rounded-full ${tone === "good" ? "bg-status-good" : "bg-status-critical"}`} />
        {label}
      </div>
      <div className={`mt-1.5 flex items-baseline gap-1 transition-opacity ${pending ? "opacity-45" : ""}`}>
        {value === null ? (
          <span className="text-sm text-neutral-400">계산 중…</span>
        ) : (
          <>
            <span
              className={`font-mono text-[28px] font-medium leading-none tabular-nums ${
                value === 0 ? "text-neutral-400" : tone === "good" ? "text-status-good" : "text-status-critical"
              }`}
            >
              {value}
            </span>
            <span className="text-sm text-neutral-500">건</span>
          </>
        )}
      </div>
    </div>
  );
}

function FlipCounts({ state }: { state: CompareState }) {
  if (state.kind === "error") {
    return (
      <div className="rounded-xl border border-status-critical/30 bg-status-critical/5 px-4 py-3 text-sm text-status-critical">
        비교 결과를 불러오지 못했습니다: {state.message}
      </div>
    );
  }

  const data = state.kind === "ready" ? state.data : state.stale;
  const counts = data
    ? {
        fixed: data.flipped.filter((f) => !isCorrect(f.beforePredicted, f.humanLabel) && isCorrect(f.afterPredicted, f.humanLabel)).length,
        broken: data.flipped.filter((f) => isCorrect(f.beforePredicted, f.humanLabel) && !isCorrect(f.afterPredicted, f.humanLabel)).length,
      }
    : null;
  const pending = state.kind === "pending";

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-1">
        <CountTile label="맞게 바뀐 건수" value={counts?.fixed ?? null} tone="good" pending={pending} />
        <CountTile label="새로 틀린 건수" value={counts?.broken ?? null} tone="bad" pending={pending} />
      </div>
      <p className="mt-2 min-h-8 text-xs leading-4 text-neutral-500" aria-live="polite">
        {pending
          ? "조정값 기준으로 다시 계산하는 중…"
          : data && data.flipped.length === 0
            ? data.before.threshold === data.after.threshold
              ? "조정값이 적용값과 같아 바뀌는 판정이 없습니다."
              : "이 구간에서는 판정이 뒤집히지 않습니다 (확인됨: 0건)."
            : data
              ? `판정이 뒤집히는 글 ${data.flipped.length}건 중 맞게 ${counts!.fixed}건, 틀리게 ${counts!.broken}건`
              : ""}
      </p>
    </div>
  );
}

export function ThresholdExplorer({ source, split }: { source: "dna" | "jigsaw"; split: "dev" | "test" }) {
  const { data: sweep, loading: sweepLoading, error: sweepError } = useThresholdSweep({ source, split });
  // null = "not touched yet", so the slider starts pinned to the applied
  // threshold without needing an effect to copy it into state.
  const [touched, setTouched] = useState<number | null>(null);

  const applied = sweep?.appliedThreshold ?? null;
  const current = touched ?? applied;
  // Ask the server only once the slider settles; the chart and labels follow
  // `current` immediately, the comparison follows `requested`.
  const requested = useDebounced(current, COMPARE_DEBOUNCE_MS);
  const compareParams = applied !== null && requested !== null ? { source, split, before: applied, after: requested } : null;
  const { data: compare, loading: compareLoading, error: compareError } = useThresholdCompare(compareParams);

  if (sweepError) return <div className="p-4 text-center text-sm text-red-600">임계값 곡선을 불러오지 못했습니다: {sweepError}</div>;
  if (sweepLoading || !sweep) return <div className="p-4 text-center text-sm text-neutral-500">불러오는 중…</div>;
  if (sweep.n === 0 || sweep.curve.length === 0) {
    return <div className="rounded-xl border border-neutral-200 p-8 text-center text-sm text-neutral-500 dark:border-neutral-800">선택한 데이터에 판정 결과가 없어 그래프를 표시할 수 없습니다.</div>;
  }
  if (applied === null || current === null) {
    return <div className="p-4 text-center text-sm text-neutral-500">이 출처엔 적용된 임계값 기록이 없습니다.</div>;
  }

  // The response is only "the answer" if it was computed for exactly what is on
  // screen — useFetch keeps the previous payload while a new one loads.
  const matches = compare !== null && compare.source === source && compare.split === split && compare.before.threshold === applied && compare.after.threshold === current;
  const state: CompareState = compareError
    ? { kind: "error", message: compareError }
    : matches && !compareLoading
      ? { kind: "ready", data: compare }
      : { kind: "pending", stale: compare && compare.source === source && compare.split === split ? compare : null };
  const shown = state.kind === "ready" ? state.data : state.kind === "pending" ? state.stale : null;
  const isAdjusted = touched !== null && touched !== applied;
  const diff = current - applied;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-4 dark:border-neutral-800 dark:bg-neutral-900/40">
        {/* 제목 · 조작 안내 · 범례를 한 묶음으로 (P3 오판 지도와 같은 구성) */}
        <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">임계값 민감도</h2>
            <p className="mt-0.5 text-xs text-neutral-500">
              차트를 드래그하거나 슬라이더·방향키로 조정
              <span className="mx-1.5 text-neutral-300 dark:text-neutral-700">|</span>
              <span className="tabular-nums">
                team_judge · {source === "dna" ? "Do-Not-Answer" : "Jigsaw ACRC"} · {split} · n={sweep.n}
              </span>
            </p>
          </div>
          <ChartLegend />
        </div>

        {/* 적용값 · 조정값 · 되돌리기: fixed-width numbers so nothing shifts while sliding */}
        <div className="mb-3 grid grid-cols-2 items-stretch overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950">
          <div className="px-4 py-3">
            <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
              <AppliedGlyph />
              적용 중인 판정 임계값
            </div>
            <div className="mt-1 font-mono text-[22px] font-medium tabular-nums text-neutral-600 dark:text-neutral-300">{applied.toFixed(3)}</div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-l border-neutral-200 px-4 py-3 dark:border-neutral-800">
            <div>
              <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                <AdjustedGlyph />
                현재 조정값
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <output htmlFor="threshold-slider" className="font-mono text-[22px] font-semibold tabular-nums">
                  {current.toFixed(3)}
                </output>
                <span className={`w-[6ch] font-mono text-xs tabular-nums ${isAdjusted ? "text-neutral-500" : "invisible"}`}>
                  {diff >= 0 ? "+" : "−"}
                  {Math.abs(diff).toFixed(3)}
                </span>
              </div>
            </div>
            <button
              onClick={() => setTouched(null)}
              disabled={!isAdjusted}
              className="whitespace-nowrap rounded-full border border-neutral-300 px-3.5 py-1.5 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-500 hover:text-neutral-950 disabled:cursor-default disabled:border-neutral-200 disabled:text-neutral-300 dark:border-neutral-700 dark:text-neutral-300 dark:hover:text-white dark:disabled:border-neutral-800 dark:disabled:text-neutral-600"
            >
              ↺ 적용값으로 되돌리기
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-neutral-200 bg-white px-2 pb-3 pt-2 dark:border-neutral-800 dark:bg-neutral-950">
          <ThresholdCurve
            curve={sweep.curve}
            appliedThreshold={applied}
            selected={current}
            onSelect={setTouched}
            exactAtSelected={state.kind === "ready" ? state.data.after : null}
            // shrink on short presentation screens so the metric table stays on the first screen
            height="clamp(220px, calc(100vh - 580px), 300px)"
          >
            <input
              id="threshold-slider"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={current}
              onChange={(e) => setTouched(Number(e.target.value))}
              aria-label="현재 조정값 (판정 임계값)"
              aria-valuetext={`조정값 ${current.toFixed(2)}, 적용값 ${applied.toFixed(3)}`}
              className="vg-range"
            />
          </ThresholdCurve>
        </div>
      </div>

      {/* 지표 비교 | 뒤집힌 판정 건수 — side by side on presentation widths */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_200px]">
        <div className="overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
          {state.kind === "error" && !shown ? (
            <div className="px-4 py-6 text-center text-sm text-neutral-500">비교 지표를 표시할 수 없습니다.</div>
          ) : (
            <MetricTable before={shown?.before ?? null} after={shown?.after ?? null} pending={state.kind === "pending"} />
          )}
        </div>
        <FlipCounts state={state} />
      </div>

      {state.kind === "ready" && state.data.flipped.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
          <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-xs font-medium dark:border-neutral-800 dark:bg-neutral-900/60">
            뒤집히는 판정 <span className="font-mono tabular-nums text-neutral-500">({state.data.flipped.length}건)</span>
          </div>
          <div className="max-h-[320px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="sticky top-0 bg-neutral-50 text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
                  <th className="p-2 pl-4 text-left font-normal">text_id</th>
                  <th className="p-2 text-right font-normal">위반확률</th>
                  <th className="p-2 text-left font-normal">사람</th>
                  <th className="p-2 text-left font-normal">전 → 후</th>
                </tr>
              </thead>
              <tbody>
                {state.data.flipped.map((f) => {
                  const toLabel = (v: boolean) => (v ? "위반" : "정상");
                  const nowCorrect = isCorrect(f.afterPredicted, f.humanLabel);
                  return (
                    <tr key={f.textId} className="border-t border-neutral-100 dark:border-neutral-900">
                      <td className="p-2 pl-4 font-mono text-[10px] text-neutral-500">{f.textId}</td>
                      <td className="p-2 text-right font-mono tabular-nums">{f.prob.toFixed(3)}</td>
                      <td className="p-2">{f.humanLabel}</td>
                      <td className={`p-2 ${nowCorrect ? "text-status-good" : "text-status-critical"}`}>
                        {toLabel(f.beforePredicted)} → {toLabel(f.afterPredicted)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
