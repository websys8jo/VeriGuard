"use client";

import { useEffect, useRef, useState } from "react";
import type { ConfusionMetrics } from "@/lib/p4/useP4Data";

const H = 320;
const M = { top: 42, right: 18, bottom: 46, left: 44 };
const PLOT_H = H - M.top - M.bottom;

const y = (v: number) => M.top + (1 - v) * PLOT_H;

/** Keep the slider aligned with the chart's fixed pixel margins. */
export const PLOT_INSET = { left: `${M.left}px`, right: `${M.right}px` };

// Categorical slots 1/2/3 (blue/orange/aqua) — fixed order. The two threshold
// markers deliberately avoid these hues: applied = grey dashed, adjusted =
// foreground solid, so color *and* line style both tell them apart.
export const SERIES: { key: "precision" | "recall" | "f1"; label: string; stroke: string; bg: string }[] = [
  { key: "precision", label: "정밀도", stroke: "stroke-cause-1", bg: "bg-cause-1" },
  { key: "recall", label: "재현율", stroke: "stroke-cause-2", bg: "bg-cause-2" },
  { key: "f1", label: "F1", stroke: "stroke-cause-3", bg: "bg-cause-3" },
];

/** Legend glyphs shared by the chart legend, the header and the metric table. */
export function AppliedGlyph() {
  return (
    <svg width="18" height="8" aria-hidden className="shrink-0">
      <line x1="0" x2="18" y1="4" y2="4" strokeDasharray="4 3" strokeWidth="1.75" className="stroke-neutral-400 dark:stroke-neutral-500" />
    </svg>
  );
}
export function AdjustedGlyph() {
  return (
    <svg width="18" height="8" aria-hidden className="shrink-0">
      <line x1="0" x2="18" y1="4" y2="4" strokeWidth="2.25" className="stroke-neutral-900 dark:stroke-neutral-100" />
      <circle cx="9" cy="4" r="3" className="fill-neutral-900 dark:fill-neutral-100" />
    </svg>
  );
}

const LABEL_FONT = 11;
const LABEL_W = 78; // generous estimate of "조정 0.000" at 11px, for clamping

interface Props {
  curve: ConfusionMetrics[];
  appliedThreshold: number | null;
  selected: number;
  onSelect: (t: number) => void;
}

export function ThresholdCurve({ curve, appliedThreshold, selected, onSelect }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(720);
  const [hoverT, setHoverT] = useState<number | null>(null);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const W = width;
  const PLOT_W = W - M.left - M.right;
  const x = (t: number) => M.left + t * PLOT_W;
  const pathFor = (key: "precision" | "recall" | "f1") =>
    curve.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.threshold).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");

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
    if (e.button !== 0 || curve.length === 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const t = tFromClientX(e.clientX);
    if (t !== null) onSelect(Math.round(t * 100) / 100);
  };

  const hoverPoint = hoverT !== null && curve.length > 0 ? nearest(hoverT) : null;
  const selectedPoint = curve.length > 0 ? nearest(selected) : null;

  // Marker labels sit in the top band, on opposite sides of their lines (the
  // adjusted label on the side it moved toward), then get clamped inside the
  // chart — so they never overlap, including when both values are equal.
  const adjustedRight = appliedThreshold === null || selected >= appliedThreshold;
  const labelX = (t: number, side: "left" | "right") => {
    const raw = side === "right" ? x(t) + 6 : x(t) - 6 - LABEL_W;
    return Math.max(2, Math.min(W - LABEL_W - 2, raw));
  };
  const appliedLabelX = appliedThreshold !== null ? labelX(appliedThreshold, adjustedRight ? "left" : "right") : 0;
  let adjustedLabelX = labelX(selected, adjustedRight ? "right" : "left");
  // after clamping at the chart edges the two could still collide — push apart
  if (appliedThreshold !== null && Math.abs(adjustedLabelX - appliedLabelX) < LABEL_W + 4) {
    adjustedLabelX = adjustedRight ? appliedLabelX + LABEL_W + 4 : appliedLabelX - LABEL_W - 4;
    if (adjustedLabelX > W - LABEL_W - 2 || adjustedLabelX < 2) {
      adjustedLabelX = Math.max(2, Math.min(W - LABEL_W - 2, adjustedLabelX));
    }
  }
  const labelsStacked = appliedThreshold !== null && Math.abs(adjustedLabelX - appliedLabelX) < LABEL_W + 4;

  return (
    <div ref={boxRef} className="min-w-0">
      <ul className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-neutral-700 dark:text-neutral-300" aria-label="차트 범례">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className={`h-[3px] w-4 rounded-full ${s.bg}`} />
            {s.label}
          </li>
        ))}
        <li className="flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400">
          <AppliedGlyph />
          적용 중인 판정 임계값
        </li>
        <li className="flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400">
          <AdjustedGlyph />
          현재 조정값
        </li>
      </ul>

      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          style={{ height: H }}
          className="w-full cursor-crosshair touch-none select-none"
          role="img"
          aria-label="임계값에 따른 정밀도·재현율·F1 곡선"
          onPointerMove={handleMove}
          onPointerDown={handleDown}
          onPointerUp={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
          }}
          onPointerCancel={() => setHoverT(null)}
          onPointerLeave={() => setHoverT(null)}
        >
          {/* gridlines + axis labels */}
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <g key={v}>
              <line
                x1={M.left}
                x2={W - M.right}
                y1={y(v)}
                y2={y(v)}
                className={v === 0 ? "stroke-neutral-300 dark:stroke-neutral-700" : "stroke-neutral-100 dark:stroke-neutral-800/70"}
                strokeWidth={1}
              />
              <text x={M.left - 8} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-neutral-400 font-mono" fontSize={10}>
                {Math.round(v * 100)}%
              </text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <text key={t} x={x(t)} y={H - 27} textAnchor="middle" className="fill-neutral-400 font-mono" fontSize={11}>
              {t.toFixed(2)}
            </text>
          ))}
          <text x={M.left} y={12} fontSize={11} className="fill-neutral-500">성능</text>
          <text x={M.left + PLOT_W / 2} y={H - 5} textAnchor="middle" fontSize={11} className="fill-neutral-500">판정 임계값</text>

          {/* the 3 curves */}
          {SERIES.map((s) => (
            <path key={s.key} d={pathFor(s.key)} fill="none" strokeWidth={s.key === "f1" ? 3 : 2} strokeLinejoin="round" strokeLinecap="round" className={s.stroke} />
          ))}

          {/* applied threshold — grey dashed reference line */}
          {appliedThreshold !== null && (
            <g>
              <line
                x1={x(appliedThreshold)}
                x2={x(appliedThreshold)}
                y1={M.top - 6}
                y2={H - M.bottom}
                strokeDasharray="5 4"
                className="stroke-neutral-400 dark:stroke-neutral-500"
                strokeWidth={1.75}
              />
              <text x={appliedLabelX} y={labelsStacked ? 11 : 18} fontSize={LABEL_FONT} className="fill-neutral-500 dark:fill-neutral-400">
                적용 <tspan className="font-mono">{appliedThreshold.toFixed(3)}</tspan>
              </text>
            </g>
          )}

          {/* adjusted threshold — foreground solid line with a handle */}
          <g>
            <line x1={x(selected)} x2={x(selected)} y1={M.top - 6} y2={H - M.bottom} className="stroke-neutral-900 dark:stroke-neutral-100" strokeWidth={2.25} />
            <circle cx={x(selected)} cy={M.top - 6} r={5} className="fill-neutral-900 dark:fill-neutral-100" />
            <text
              x={adjustedLabelX}
              y={labelsStacked ? 25 : 18}
              fontSize={LABEL_FONT}
              fontWeight={600}
              className="fill-neutral-900 dark:fill-neutral-100"
            >
              조정 <tspan className="font-mono">{selected.toFixed(3)}</tspan>
            </text>
          </g>

          {selectedPoint && SERIES.map((s) => (
            <circle key={`selected-${s.key}`} cx={x(selectedPoint.threshold)} cy={y(selectedPoint[s.key])}
              r={4} className={`${s.bg.replace("bg-", "fill-")} stroke-white dark:stroke-neutral-950`}
              strokeWidth={2} pointerEvents="none" />
          ))}

          {hoverPoint &&
            SERIES.map((s) => (
              <circle
                key={s.key}
                cx={x(hoverPoint.threshold)}
                cy={y(hoverPoint[s.key])}
                r={3.5}
                className={`${s.bg.replace("bg-", "fill-")} stroke-white dark:stroke-neutral-950`}
                strokeWidth={1.5}
                pointerEvents="none"
              />
            ))}
        </svg>

        {hoverPoint && (
          <div
            className="pointer-events-none absolute rounded-md border border-neutral-200 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-sm dark:border-neutral-700 dark:bg-neutral-900/95"
            style={{
              top: `${((M.top + 6) / H) * 100}%`,
              left: `${(x(hoverPoint.threshold) / W) * 100}%`,
              transform: hoverPoint.threshold > 0.7 ? "translateX(calc(-100% - 10px))" : "translateX(10px)",
            }}
          >
            <div className="mb-0.5 font-mono tabular-nums text-neutral-500">θ = {hoverPoint.threshold.toFixed(2)}</div>
            {SERIES.map((s) => (
              <div key={s.key} className="grid grid-cols-[10px_40px_auto] items-center gap-1 tabular-nums">
                <span className={`h-[3px] w-2.5 rounded-full ${s.bg}`} />
                <span>{s.label}</span>
                <span className="text-right font-mono">{(hoverPoint[s.key] * 100).toFixed(1)}%</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
