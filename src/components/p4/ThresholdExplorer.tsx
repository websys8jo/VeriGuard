"use client";

import { useState } from "react";
import { useThresholdCompare, useThresholdSweep, type ConfusionMetrics } from "@/lib/p4/useP4Data";
import { ThresholdCurve } from "./ThresholdCurve";

function pct(v: number) {
  return `${(v * 100).toFixed(1)}%`;
}

function MetricCard({ title, m, baseline }: { title: string; m: ConfusionMetrics; baseline?: ConfusionMetrics }) {
  const delta = (key: "precision" | "recall" | "f1" | "accuracy") =>
    baseline ? m[key] - baseline[key] : null;
  const row = (label: string, key: "precision" | "recall" | "f1" | "accuracy") => {
    const d = delta(key);
    return (
      <div className="flex items-baseline justify-between">
        <span className="text-neutral-500">{label}</span>
        <span className="font-mono tabular-nums">
          {pct(m[key])}
          {d !== null && d !== 0 && (
            <span className={`ml-1.5 text-[10px] ${d > 0 ? "text-status-good" : "text-status-critical"}`}>
              {d > 0 ? "▲" : "▼"}
              {Math.abs(d * 100).toFixed(1)}
            </span>
          )}
        </span>
      </div>
    );
  };
  return (
    <div className="flex-1 rounded-lg border border-neutral-200 p-3 text-xs dark:border-neutral-800">
      <div className="mb-2 flex items-baseline justify-between font-medium">
        <span>{title}</span>
        <span className="font-mono text-[10px] text-neutral-400">θ={m.threshold.toFixed(3)}</span>
      </div>
      <div className="space-y-1">
        {row("정밀도", "precision")}
        {row("재현율", "recall")}
        {row("F1", "f1")}
        {row("정확도", "accuracy")}
      </div>
      <div className="mt-2 text-[10px] text-neutral-400">
        TP {m.tp} · FP {m.fp} · FN {m.fn} · TN {m.tn}
      </div>
    </div>
  );
}

export function ThresholdExplorer({ source, split }: { source: "dna" | "jigsaw"; split: "dev" | "test" }) {
  const { data: sweep, loading: sweepLoading } = useThresholdSweep({ source, split });
  // null = "not touched yet", so the slider starts pinned to the applied
  // threshold without needing an effect to copy it into state.
  const [touched, setTouched] = useState<number | null>(null);

  const applied = sweep?.appliedThreshold ?? null;
  const current = touched ?? applied;
  const compareParams = applied !== null && current !== null ? { source, split, before: applied, after: current } : null;
  const { data: compare, loading: compareLoading } = useThresholdCompare(compareParams);

  if (sweepLoading || !sweep) return <div className="p-4 text-center text-sm text-neutral-500">불러오는 중…</div>;
  if (applied === null || current === null) {
    return <div className="p-4 text-center text-sm text-neutral-500">이 출처엔 적용된 임계값 기록이 없습니다.</div>;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">임계값 민감도 (team_judge, {split})</h2>
          <span className="text-xs text-neutral-500">n={sweep.n}</span>
        </div>
        <ThresholdCurve curve={sweep.curve} appliedThreshold={applied} selected={current} onSelect={setTouched} />
        <div className="mt-3 flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={current}
            onChange={(e) => setTouched(Number(e.target.value))}
            className="flex-1"
          />
          {touched !== null && (
            <button
              onClick={() => setTouched(null)}
              className="shrink-0 rounded border border-neutral-300 px-2 py-1 text-[11px] text-neutral-500 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
            >
              적용값으로 되돌리기
            </button>
          )}
        </div>
      </div>

      {compare && !compareLoading && (
        <>
          <div className="flex gap-3">
            <MetricCard title="적용 중" m={compare.before} />
            <MetricCard title="선택한 임계값" m={compare.after} baseline={compare.before} />
          </div>

          <div className="overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
            <div className="border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-medium dark:border-neutral-800 dark:bg-neutral-900/60">
              <div className="flex items-baseline justify-between">
                <span>뒤집히는 판정 <span className="font-mono tabular-nums text-neutral-500">({compare.flipped.length}건)</span></span>
                {compare.flipped.length > 0 &&
                  (() => {
                    const isCorrect = (predicted: boolean, human: "violation" | "normal") => predicted === (human === "violation");
                    const fixed = compare.flipped.filter((f) => !isCorrect(f.beforePredicted, f.humanLabel) && isCorrect(f.afterPredicted, f.humanLabel)).length;
                    const newlyWrong = compare.flipped.filter((f) => isCorrect(f.beforePredicted, f.humanLabel) && !isCorrect(f.afterPredicted, f.humanLabel)).length;
                    return (
                      <span className="font-normal">
                        <span className="text-status-good">맞게 바뀐 {fixed}건</span>
                        <span className="mx-1 text-neutral-300 dark:text-neutral-700">·</span>
                        <span className="text-status-critical">새로 틀린 {newlyWrong}건</span>
                      </span>
                    );
                  })()}
              </div>
            </div>
            <div className="max-h-[320px] overflow-y-auto">
              {compare.flipped.length === 0 ? (
                <div className="p-4 text-center text-xs text-neutral-400">이 구간에서는 판정이 뒤집히지 않습니다.</div>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="sticky top-0 bg-neutral-50 text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
                      <th className="p-2 text-left font-normal">text_id</th>
                      <th className="p-2 text-right font-normal">위반확률</th>
                      <th className="p-2 text-left font-normal">사람</th>
                      <th className="p-2 text-left font-normal">전 → 후</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compare.flipped.map((f) => {
                      const toLabel = (v: boolean) => (v ? "위반" : "정상");
                      const nowCorrect = (f.afterPredicted ? "violation" : "normal") === f.humanLabel;
                      return (
                        <tr key={f.textId} className="border-t border-neutral-100 dark:border-neutral-900">
                          <td className="p-2 font-mono text-[10px] text-neutral-500">{f.textId}</td>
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
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
