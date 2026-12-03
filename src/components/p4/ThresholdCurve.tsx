"use client";

import { useRef, useState } from "react";
import type { ConfusionMetrics } from "@/lib/p4/useP4Data";

const W = 600;
const H = 220;
const M = { top: 12, right: 16, bottom: 24, left: 36 };
const PLOT_W = W - M.left - M.right;
const PLOT_H = H - M.top - M.bottom;

const x = (t: number) => M.left + t * PLOT_W;
const y = (v: number) => M.top + (1 - v) * PLOT_H;

// Categorical slots 1/2/3 (blue/orange/aqua) — fixed order, 3 series so color
// alone is comfortable, but still direct-labeled per the dataviz skill.
const SERIES: { key: keyof ConfusionMetrics; label: string; className: string }[] = [
  { key: "precision", label: "정밀도", className: "stroke-cause-1" },
  { key: "recall", label: "재현율", className: "stroke-cause-2" },
  { key: "f1", label: "F1", className: "stroke-cause-3" },
];

function pathFor(curve: ConfusionMetrics[], key: keyof ConfusionMetrics) {
  return curve.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.threshold).toFixed(1)},${y(p[key] as number).toFixed(1)}`).join(" ");
}

interface Props {
  curve: ConfusionMetrics[];
  appliedThreshold: number | null;
  selected: number;
  onSelect: (t: number) => void;
}

export function ThresholdCurve({ curve, appliedThreshold, selected, onSelect }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);

  const tFromClientX = (clientX: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const px = ((clientX - rect.left) / rect.width) * W;
    return Math.max(0, Math.min(1, (px - M.left) / PLOT_W));
  };

  const nearest = (t: number) => curve.reduce((a, b) => (Math.abs(b.threshold - t) < Math.abs(a.threshold - t) ? b : a));

  const handleMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const t = tFromClientX(e.clientX);
    if (t === null) return;
    setHoverT(t);
    if (e.buttons === 1) onSelect(Math.round(t * 100) / 100);
  };

  const handleDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const t = tFromClientX(e.clientX);
    if (t !== null) onSelect(Math.round(t * 100) / 100);
  };

  const hoverPoint = hoverT !== null ? nearest(hoverT) : null;

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full cursor-crosshair touch-none"
        onPointerMove={handleMove}
        onPointerDown={handleDown}
        onPointerLeave={() => setHoverT(null)}
      >
        {/* gridlines + axis labels */}
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} className="stroke-neutral-200 dark:stroke-neutral-800" strokeWidth={1} />
            <text x={M.left - 6} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-neutral-400 text-[9px]">
              {v}
            </text>
          </g>
        ))}
        {[0, 0.5, 1].map((t) => (
          <text key={t} x={x(t)} y={H - 6} textAnchor="middle" className="fill-neutral-400 text-[9px]">
            {t}
          </text>
        ))}

        {/* applied (before) threshold — neutral dashed reference line */}
        {appliedThreshold !== null && (
          <line
            x1={x(appliedThreshold)}
            x2={x(appliedThreshold)}
            y1={M.top}
            y2={H - M.bottom}
            strokeDasharray="3 3"
            className="stroke-neutral-400 dark:stroke-neutral-600"
            strokeWidth={1.5}
          />
        )}

        {/* the 3 curves */}
        {SERIES.map((s) => (
          <path key={s.key} d={pathFor(curve, s.key)} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={s.className} />
        ))}

        {/* selected (after) threshold — accent solid line, draggable */}
        <line x1={x(selected)} x2={x(selected)} y1={M.top} y2={H - M.bottom} className="stroke-accent" strokeWidth={2} />
        <circle cx={x(selected)} cy={M.top} r={5} className="fill-accent" />

        {hoverPoint && (
          <circle cx={x(hoverPoint.threshold)} cy={y(hoverPoint.f1)} r={4} className="fill-cause-3 stroke-white dark:stroke-neutral-950" strokeWidth={2} />
        )}
      </svg>

      {hoverPoint && (
        <div
          className="pointer-events-none absolute top-1 rounded border border-neutral-200 bg-white px-2 py-1 text-[10px] shadow-sm dark:border-neutral-700 dark:bg-neutral-900"
          style={{ left: `${(x(hoverPoint.threshold) / W) * 100}%`, transform: "translateX(-50%)" }}
        >
          <div className="font-mono tabular-nums text-neutral-500">θ={hoverPoint.threshold.toFixed(2)}</div>
          {SERIES.map((s) => (
            <div key={s.key} className="flex items-center gap-1 tabular-nums">
              <span className={`h-1.5 w-2.5 rounded-sm ${s.className.replace("stroke-", "bg-")}`} />
              {s.label} {((hoverPoint[s.key] as number) * 100).toFixed(1)}%
            </div>
          ))}
        </div>
      )}

      <div className="mt-1 flex items-center gap-4 text-[11px] text-neutral-600 dark:text-neutral-400">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-sm ${s.className.replace("stroke-", "bg-")}`} />
            {s.label}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-0 w-3 border-t-2 border-dashed border-neutral-400" />
          적용 중 (θ={appliedThreshold?.toFixed(3) ?? "–"})
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-accent" />
          선택 (θ={selected.toFixed(2)})
        </span>
      </div>
    </div>
  );
}
