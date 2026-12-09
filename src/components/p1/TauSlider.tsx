"use client";

import type { TauGridRow } from "@/lib/rules/useP1Data";

interface Props {
  tau: number;
  onChange: (tau: number) => void;
  tauGrid: TauGridRow[] | null;
  source: "dna" | "jigsaw";
  split: "dev" | "test";
}

const TAU_MAX = 0.6;
const THUMB = 16; // matches .vg-range thumb width in globals.css

function pct(v: number | undefined) {
  return v === undefined ? "–" : `${(v * 100).toFixed(1)}%`;
}

function Stat({ label, value, strong, hint }: { label: string; value: string; strong?: boolean; hint?: string }) {
  return (
    <div className="min-w-[64px]" title={hint}>
      <div className="text-[11px] text-neutral-500">
        {label}
        {hint && <span className="ml-0.5 cursor-help text-neutral-400" aria-hidden>ⓘ</span>}
      </div>
      <div
        className={`font-mono tabular-nums ${
          strong ? "text-[17px] font-semibold" : "text-[15px] text-neutral-700 dark:text-neutral-300"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

export function TauSlider({ tau, onChange, tauGrid, source, split }: Props) {
  const row = tauGrid?.find(
    (r) => r.source === source && r.split === split && Math.abs(r.tau - tau) < 0.001,
  );

  const bestDevTau = tauGrid
    ?.filter((r) => r.source === source && r.split === "dev")
    .reduce<TauGridRow | null>((best, r) => (!best || r.topk1_acc > best.topk1_acc ? r : best), null);
  const atBest = bestDevTau ? Math.abs(bestDevTau.tau - tau) < 0.001 : false;

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950">
      <div className="flex min-w-[220px] flex-1 items-center gap-4">
        <div className="flex shrink-0 flex-col">
          <label htmlFor="tau-slider" className="text-[11px] text-neutral-500">
            유사도 임계값 τ
          </label>
          <output htmlFor="tau-slider" className="font-mono text-[22px] font-semibold leading-tight tabular-nums">
            {tau.toFixed(2)}
          </output>
        </div>
        <div className="min-w-0 flex-1">
          <input
            id="tau-slider"
            type="range"
            min={0}
            max={TAU_MAX}
            step={0.02}
            value={tau}
            onChange={(e) => onChange(Number(e.target.value))}
            className="vg-range"
          />
          {/* The best-τ marker sits under its slider position and doubles as the
              "jump to best" button. */}
          <div className="relative h-5 text-[10px]">
            {bestDevTau && (
              <button
                type="button"
                onClick={() => onChange(bestDevTau.tau)}
                aria-label={`dev 최적 τ ${bestDevTau.tau.toFixed(2)}로 설정`}
                title="dev에서 top-1 정확도가 가장 높은 τ로 이동"
                className={`absolute top-0.5 whitespace-nowrap rounded px-1 font-mono leading-4 transition-colors ${
                  atBest ? "text-accent" : "text-neutral-500 hover:bg-accent/10 hover:text-accent"
                }`}
                style={{
                  left: `calc(${THUMB / 2}px + (100% - ${THUMB}px) * ${bestDevTau.tau / TAU_MAX})`,
                  // Near the right end, hang the label to the left so it never covers the max label.
                  transform: bestDevTau.tau / TAU_MAX > 0.6 ? "translateX(calc(-100% + 9px))" : "translateX(-9px)",
                }}
              >
                ▲ dev 최적 {bestDevTau.tau.toFixed(2)}
              </button>
            )}
            <span className="absolute right-0 top-0.5 font-mono leading-4 text-neutral-400">{TAU_MAX}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-5">
          <Stat label="top-1 정확도" value={pct(row?.topk1_acc)} strong />
          <Stat label="top-3 정확도" value={pct(row?.topk3_acc)} />
          <Stat label="방문 비율" hint="전체 규칙 노드 중 BFS가 방문한 비율 · 낮을수록 적게 탐색" value={pct(row?.efficiency)} />
        </div>
        <span className="font-mono text-[10px] text-neutral-400">
          {row ? `n=${row.n.toLocaleString()} · ${split}` : " "}
        </span>
      </div>
    </div>
  );
}
