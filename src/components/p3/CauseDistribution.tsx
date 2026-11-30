"use client";

import { CAUSE_BG_CLASS, CAUSE_CODES, CAUSE_LABELS, CAUSE_LABEL_TEXT, K_OPTIONS, type CauseCode, type K } from "@/lib/p3/causes";

const SOURCE_LABELS: Record<"dna" | "jigsaw", string> = {
  dna: "Do-Not-Answer",
  jigsaw: "Jigsaw ACRC",
};

interface Props {
  summary: { dna: Record<CauseCode, number>; jigsaw: Record<CauseCode, number> } | null;
  k: K;
  onKChange: (k: K) => void;
  selectedCause: CauseCode | null;
  onSelectCause: (c: CauseCode | null) => void;
}

export function CauseDistribution({ summary, k, onKChange, selectedCause, onSelectCause }: Props) {
  return (
    <div className="space-y-4 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">틀린 글, 원인별 분포</h2>
        <div className="flex items-center gap-1 text-xs">
          <span className="text-neutral-500">k =</span>
          {K_OPTIONS.map((opt) => (
            <button
              key={opt}
              onClick={() => onKChange(opt)}
              className={`rounded px-2 py-1 font-mono ${
                k === opt
                  ? "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-black"
                  : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-700"
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      </div>

      {summary &&
        (["dna", "jigsaw"] as const).map((source) => {
          const counts = summary[source];
          const total = CAUSE_CODES.reduce((sum, c) => sum + counts[c], 0);
          const nonzero = CAUSE_CODES.filter((c) => counts[c] > 0);
          return (
            <div key={source}>
              <div className="mb-1 flex items-baseline justify-between text-xs">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">{SOURCE_LABELS[source]}</span>
                <span className="font-mono tabular-nums text-neutral-500">{total}건</span>
              </div>
              {total === 0 ? (
                <div className="h-6 rounded-md bg-neutral-100 dark:bg-neutral-800" />
              ) : (
                <div className="flex h-6 gap-0.5" role="img" aria-label={`${SOURCE_LABELS[source]} 원인별 분포`}>
                  {nonzero.map((c, i) => {
                    const share = counts[c] / total;
                    const dimmed = selectedCause !== null && selectedCause !== c;
                    return (
                      <button
                        key={c}
                        title={`${CAUSE_LABELS[c]}: ${counts[c]}건 (${(share * 100).toFixed(0)}%)`}
                        onClick={() => onSelectCause(selectedCause === c ? null : c)}
                        style={{ flexGrow: counts[c], flexBasis: 0 }}
                        className={`${CAUSE_BG_CLASS[c]} flex min-w-[2px] items-center justify-center transition-opacity ${
                          dimmed ? "opacity-30" : "opacity-100"
                        } ${i === 0 ? "rounded-l-md" : ""} ${i === nonzero.length - 1 ? "rounded-r-md" : ""}`}
                      >
                        {share >= 0.08 && (
                          <span className="text-[11px] font-medium tabular-nums" style={{ color: CAUSE_LABEL_TEXT[c] }}>
                            {counts[c]}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-neutral-100 pt-3 text-xs text-neutral-600 dark:border-neutral-900 dark:text-neutral-400">
        {CAUSE_CODES.map((c) => (
          <button
            key={c}
            onClick={() => onSelectCause(selectedCause === c ? null : c)}
            className={`flex items-center gap-1.5 rounded px-1 py-0.5 ${selectedCause === c ? "bg-neutral-100 dark:bg-neutral-800" : ""}`}
          >
            <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${CAUSE_BG_CLASS[c]}`} />
            {CAUSE_LABELS[c]}
          </button>
        ))}
        {selectedCause !== null && (
          <button onClick={() => onSelectCause(null)} className="text-neutral-400 underline-offset-2 hover:underline">
            선택 해제
          </button>
        )}
      </div>
    </div>
  );
}
