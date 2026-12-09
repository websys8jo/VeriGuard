"use client";

import { MODEL_SHORT_LABELS } from "@/lib/p2/models";
import { useSourceMetrics, type SourceMetricsResponse } from "@/lib/p2/useP2Data";

const SOURCE_LABELS: Record<string, string> = { dna: "Do-Not-Answer", jigsaw: "Jigsaw ACRC" };

function num(v: number | null, digits = 3): string {
  return v === null ? "–" : v.toFixed(digits);
}

function Table({ data }: { data: SourceMetricsResponse }) {
  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800">
      <div className="border-b border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs font-medium dark:border-neutral-800 dark:bg-neutral-900/60">
        {SOURCE_LABELS[data.source ?? ""] ?? data.source} · {data.split}
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-neutral-500">
            <th className="px-2 py-1 text-left font-normal">모델</th>
            <th className="px-2 py-1 text-right font-normal">ROC-AUC</th>
            <th className="px-2 py-1 text-right font-normal">PR-AUC</th>
            <th className="px-2 py-1 text-right font-normal">F1</th>
            <th className="px-2 py-1 text-right font-normal">κ(사람)</th>
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r) => (
            <tr key={r.model} className="border-t border-neutral-100 dark:border-neutral-900">
              <td className="px-2 py-1 font-medium">{MODEL_SHORT_LABELS[r.model as keyof typeof MODEL_SHORT_LABELS] ?? r.model}</td>
              <td className="px-2 py-1 text-right font-mono tabular-nums">{num(r.rocAuc)}</td>
              <td className="px-2 py-1 text-right font-mono tabular-nums">{num(r.prAuc)}</td>
              <td className="px-2 py-1 text-right font-mono tabular-nums">{num(r.f1)}</td>
              <td className="px-2 py-1 text-right font-mono tabular-nums">{num(r.kappaHuman)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Surfaces the ROC-AUC/PR-AUC/F1/Cohen's-kappa-vs-human metrics_cache already
 * has per source — only computed for condition=default, dna/jigsaw (not prosocial,
 * which has no rule-based ground truth to score against). */
export function SourceMetricsPanel({ source, split }: { source: string; split: string }) {
  const effectiveSplit = split === "dev" ? "dev" : "test";
  const showDna = source === "all" || source === "dna";
  const showJigsaw = source === "all" || source === "jigsaw";

  const { data: dna } = useSourceMetrics({ source: "dna", split: effectiveSplit });
  const { data: jigsaw } = useSourceMetrics({ source: "jigsaw", split: effectiveSplit });

  if (source === "prosocial") {
    return (
      <div className="rounded-lg border border-dashed border-neutral-300 p-3 text-xs text-neutral-500 dark:border-neutral-700">
        ProsocialDialog는 규칙 기준 정답이 없어 ROC-AUC/PR-AUC/F1/κ가 계산되지 않습니다 (metrics_cache에
        source=prosocial 행이 없음).
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      {showDna && dna && <Table data={dna} />}
      {showJigsaw && jigsaw && <Table data={jigsaw} />}
    </div>
  );
}
