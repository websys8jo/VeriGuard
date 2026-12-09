"use client";

import { useEffect, useRef, useState } from "react";
import type { ConfusionMetrics } from "@/lib/p4/useP4Data";

// Drawn in real pixels (measured width, fixed height) — same approach as the P3
// map — so type, strokes and dots keep one size at any screen width.
const M = { top: 36, right: 20, bottom: 44, left: 46 };
const THUMB = 16; // .vg-range thumb diameter: pad the slider so its thumb centre tracks x(t)

// Categorical slots 1/2/3 (blue/orange/aqua) — fixed order. The two threshold
// markers deliberately avoid these hues: applied = grey dashed, adjusted =
// foreground solid, so color *and* line style both tell them apart.
export const SERIES: { key: "precision" | "recall" | "f1"; label: string; stroke: string; fill: string; bg: string }[] = [
  { key: "precision", label: "정밀도", stroke: "stroke-cause-1", fill: "fill-cause-1", bg: "bg-cause-1" },
  { key: "recall", label: "재현율", stroke: "stroke-cause-2", fill: "fill-cause-2", bg: "bg-cause-2" },
  { key: "f1", label: "F1", stroke: "stroke-cause-3", fill: "fill-cause-3", bg: "bg-cause-3" },
];
type Series = (typeof SERIES)[number];
type SeriesKey = Series["key"];

/** Precision is undefined where nothing is predicted as a violation (tp+fp=0).
 * The API reports 0 there, which draws a false cliff — leave a gap instead. */
function defined(p: ConfusionMetrics, key: SeriesKey) {
  return key !== "precision" || p.tp + p.fp > 0;
}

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

export function ChartLegend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-700 dark:text-neutral-300" aria-label="차트 범례">
      {SERIES.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className={`rounded-full ${s.bg} ${s.key === "f1" ? "h-[3px]" : "h-0.5"} w-3.5`} />
          {s.label}
        </li>
      ))}
      <li className="flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400">
        <AppliedGlyph />
        적용값
      </li>
      <li className="flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400">
        <AdjustedGlyph />
        조정값
      </li>
    </ul>
  );
}

/** Linear interpolation on the sweep grid — dot positions while the exact
 * comparison for the adjusted threshold is still loading. */
function interp(curve: ConfusionMetrics[], t: number, key: SeriesKey): number | null {
  if (curve.length === 0) return null;
  let i = curve.findIndex((p) => p.threshold >= t);
  if (i === -1) i = curve.length - 1;
  const b = curve[i];
  const a = curve[Math.max(0, i - 1)];
  if (!defined(b, key)) return null;
  if (!defined(a, key) || b.threshold === a.threshold) return b[key];
  return a[key] + ((b[key] - a[key]) * (t - a.threshold)) / (b.threshold - a.threshold);
}

interface Props {
  curve: ConfusionMetrics[];
  appliedThreshold: number | null;
  selected: number;
  onSelect: (t: number) => void;
  /** Exact metrics at the adjusted threshold once the comparison for it is
   * confirmed — the same numbers as the table, so the chart never disagrees. */
  exactAtSelected?: ConfusionMetrics | null;
  /** CSS height of the plot box (any CSS length, e.g. a clamp() tied to the
   * viewport); the chart measures it and draws at that pixel height. */
  height?: string;
  /** Rendered under the plot, padded so a range input's thumb lines up with x(t). */
  children?: React.ReactNode;
}

const VALUE_W = 62;
const VALUE_H = 20;
const PILL_W = 88;

export function ThresholdCurve({ curve, appliedThreshold, selected, onSelect, exactAtSelected = null, height = "300px", children }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hoverT, setHoverT] = useState<number | null>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const W = size.w;
  const H = size.h;
  const plotW = Math.max(0, W - M.left - M.right);
  const plotH = H - M.top - M.bottom;
  const x = (t: number) => M.left + t * plotW;
  const y = (v: number) => M.top + (1 - v) * plotH;

  const tFromClientX = (clientX: number) => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect || plotW <= 0) return null;
    return Math.max(0, Math.min(1, (clientX - rect.left - M.left) / plotW));
  };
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

  const pathFor = (key: SeriesKey) => {
    let d = "";
    let pen = false;
    for (const p of curve) {
      if (!defined(p, key)) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${x(p.threshold).toFixed(1)},${y(p[key]).toFixed(1)}`;
      pen = true;
    }
    return d;
  };

  const nearest = (t: number) => curve.reduce((a, b) => (Math.abs(b.threshold - t) < Math.abs(a.threshold - t) ? b : a));
  const xs = x(selected);
  const hoverPoint = hoverT !== null && curve.length > 0 ? nearest(hoverT) : null;
  const showHover = hoverPoint !== null && Math.abs(x(hoverPoint.threshold) - xs) > 4;

  // ── where the adjusted line crosses each curve ──
  const dots = SERIES.map((s) => ({
    s,
    v: exactAtSelected ? (defined(exactAtSelected, s.key) ? exactAtSelected[s.key] : null) : interp(curve, selected, s.key),
  })).filter((d): d is { s: Series; v: number } => d.v !== null);

  // value tags beside the line: stacked top→bottom with a minimum gap, then
  // nudged back inside the plot if the stack runs past the floor
  const tagsLeft = xs + 12 + VALUE_W > W - 4;
  const tags = [...dots].sort((a, b) => b.v - a.v).map((d) => ({ ...d, ty: y(d.v) }));
  for (let i = 1; i < tags.length; i++) tags[i].ty = Math.max(tags[i].ty, tags[i - 1].ty + VALUE_H + 3);
  const spill = tags.length ? tags[tags.length - 1].ty - (H - M.bottom - VALUE_H / 2) : 0;
  if (spill > 0) tags.forEach((t) => (t.ty -= spill));

  // ── top marker labels: opposite sides of their lines, clamped, never overlapping ──
  const adjustedRight = appliedThreshold === null || selected >= appliedThreshold;
  const pillX = (t: number, side: "left" | "right") =>
    Math.max(2, Math.min(W - PILL_W - 2, side === "right" ? x(t) + 8 : x(t) - 8 - PILL_W));
  const appliedPillX = appliedThreshold !== null ? pillX(appliedThreshold, adjustedRight ? "left" : "right") : 0;
  let adjustedPillX = pillX(selected, adjustedRight ? "right" : "left");
  if (appliedThreshold !== null && Math.abs(adjustedPillX - appliedPillX) < PILL_W + 4) {
    adjustedPillX = Math.max(2, Math.min(W - PILL_W - 2, adjustedRight ? appliedPillX + PILL_W + 4 : appliedPillX - PILL_W - 4));
  }
  const pillsStacked = appliedThreshold !== null && Math.abs(adjustedPillX - appliedPillX) < PILL_W + 4;

  const bandFrom = appliedThreshold !== null ? Math.min(appliedThreshold, selected) : selected;
  const bandTo = appliedThreshold !== null ? Math.max(appliedThreshold, selected) : selected;

  return (
    <div className="min-w-0">
      <div ref={boxRef} className="relative" style={{ height }}>
        {W > 0 && H > M.top + M.bottom && (
          <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label="판정 임계값에 따른 정밀도·재현율·F1 곡선"
            className="absolute inset-0 cursor-crosshair touch-none select-none"
            onPointerMove={handleMove}
            onPointerDown={handleDown}
            onPointerUp={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
            }}
            onPointerCancel={() => setHoverT(null)}
            onPointerLeave={() => setHoverT(null)}
          >
            {/* the range that changes between applied and adjusted */}
            {bandTo - bandFrom > 0.0005 && (
              <rect x={x(bandFrom)} y={M.top} width={x(bandTo) - x(bandFrom)} height={plotH} className="fill-neutral-900/[0.05] dark:fill-white/[0.07]" />
            )}

            {/* y grid */}
            {[0, 0.25, 0.5, 0.75, 1].map((v) => (
              <g key={`y${v}`}>
                <line
                  x1={M.left}
                  x2={W - M.right}
                  y1={y(v)}
                  y2={y(v)}
                  strokeWidth={1}
                  className={v === 0 ? "stroke-neutral-300 dark:stroke-neutral-700" : "stroke-neutral-200/80 dark:stroke-neutral-800"}
                  strokeDasharray={v === 0 ? undefined : "2 4"}
                />
                <text x={M.left - 10} y={y(v)} textAnchor="end" dominantBaseline="central" fontSize={11} className="fill-neutral-400 tabular-nums">
                  {v * 100}%
                </text>
              </g>
            ))}

            {/* x ticks */}
            {Array.from({ length: 11 }, (_, i) => i / 10).map((t, i) => (
              <g key={`x${i}`}>
                <line x1={x(t)} x2={x(t)} y1={H - M.bottom} y2={H - M.bottom + (i % 2 === 0 ? 5 : 3)} className="stroke-neutral-300 dark:stroke-neutral-700" />
                {i % 2 === 0 && (
                  <text x={x(t)} y={H - M.bottom + 18} textAnchor="middle" fontSize={11} className="fill-neutral-400 tabular-nums">
                    {t.toFixed(1)}
                  </text>
                )}
              </g>
            ))}
            <text x={W - M.right} y={H - 4} textAnchor="end" fontSize={11} className="fill-neutral-500 dark:fill-neutral-400">
              판정 임계값 →
            </text>

            {/* curves — F1 a touch heavier: it's the one the threshold was tuned on */}
            {SERIES.map((s) => (
              <path key={s.key} d={pathFor(s.key)} fill="none" strokeWidth={s.key === "f1" ? 2.75 : 2} strokeLinejoin="round" strokeLinecap="round" className={s.stroke} />
            ))}

            {/* applied — grey dashed */}
            {appliedThreshold !== null && (
              <g pointerEvents="none">
                <line
                  x1={x(appliedThreshold)}
                  x2={x(appliedThreshold)}
                  y1={M.top - 6}
                  y2={H - M.bottom}
                  strokeDasharray="5 4"
                  strokeWidth={1.5}
                  className="stroke-neutral-400 dark:stroke-neutral-500"
                />
                <text
                  x={adjustedRight ? appliedPillX + PILL_W : appliedPillX}
                  y={pillsStacked ? 11 : 20}
                  textAnchor={adjustedRight ? "end" : "start"}
                  fontSize={11.5}
                  className="fill-neutral-500 dark:fill-neutral-400"
                >
                  적용 <tspan className="tabular-nums">{appliedThreshold.toFixed(3)}</tspan>
                </text>
              </g>
            )}

            {/* adjusted — foreground solid with a handle */}
            <g pointerEvents="none">
              <line x1={xs} x2={xs} y1={M.top - 6} y2={H - M.bottom} strokeWidth={2} className="stroke-neutral-900 dark:stroke-neutral-100" />
              <circle cx={xs} cy={M.top - 6} r={4.5} className="fill-neutral-900 dark:fill-neutral-100" />
              <text
                x={adjustedRight ? adjustedPillX : adjustedPillX + PILL_W}
                y={pillsStacked ? 27 : 20}
                textAnchor={adjustedRight ? "start" : "end"}
                fontSize={12}
                fontWeight={600}
                className="fill-neutral-900 dark:fill-neutral-100"
              >
                조정 <tspan className="tabular-nums">{selected.toFixed(3)}</tspan>
              </text>
            </g>

            {/* hover guide (skipped when it sits on the adjusted line) */}
            {showHover && (
              <g pointerEvents="none">
                <line x1={x(hoverPoint.threshold)} x2={x(hoverPoint.threshold)} y1={M.top} y2={H - M.bottom} strokeWidth={1} className="stroke-neutral-300 dark:stroke-neutral-600" />
                {SERIES.filter((s) => defined(hoverPoint, s.key)).map((s) => (
                  <circle key={s.key} cx={x(hoverPoint.threshold)} cy={y(hoverPoint[s.key])} r={3} strokeWidth={1.5} className={`${s.fill} stroke-white dark:stroke-neutral-950`} />
                ))}
              </g>
            )}

            {/* crossing dots + value tags (tags only once the exact numbers are in) */}
            <g pointerEvents="none">
              {dots.map(({ s, v }) => (
                <circle key={s.key} cx={xs} cy={y(v)} r={4.5} strokeWidth={2} className={`${s.fill} stroke-white dark:stroke-neutral-950`} />
              ))}
              {exactAtSelected &&
                tags.map(({ s, v, ty }) => {
                  const tx = tagsLeft ? xs - 12 - VALUE_W : xs + 12;
                  return (
                    <g key={s.key}>
                      <rect x={tx} y={ty - VALUE_H / 2} width={VALUE_W} height={VALUE_H} rx={6} strokeWidth={1} className="fill-white stroke-neutral-200 dark:fill-neutral-900 dark:stroke-neutral-700" />
                      <circle cx={tx + 10} cy={ty} r={3.25} className={s.fill} />
                      <text x={tx + VALUE_W - 8} y={ty} textAnchor="end" dominantBaseline="central" fontSize={11.5} fontWeight={600} className="fill-neutral-900 tabular-nums dark:fill-neutral-100">
                        {(v * 100).toFixed(1)}%
                      </text>
                    </g>
                  );
                })}
            </g>
          </svg>
        )}

        {showHover && (
          <div
            className="pointer-events-none absolute z-10 rounded-md border border-neutral-200 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-sm dark:border-neutral-700 dark:bg-neutral-900/95"
            style={{
              top: M.top + 4,
              left: x(hoverPoint.threshold),
              transform: x(hoverPoint.threshold) > W - 150 ? "translateX(calc(-100% - 10px))" : "translateX(10px)",
            }}
          >
            <div className="mb-0.5 tabular-nums text-neutral-500">임계값 {hoverPoint.threshold.toFixed(2)}</div>
            {SERIES.map((s) => (
              <div key={s.key} className="grid grid-cols-[10px_40px_auto] items-center gap-1 tabular-nums">
                <span className={`h-[3px] w-2.5 rounded-full ${s.bg}`} />
                <span>{s.label}</span>
                <span className="text-right">{defined(hoverPoint, s.key) ? `${(hoverPoint[s.key] * 100).toFixed(1)}%` : "–"}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {children && <div style={{ paddingLeft: M.left - THUMB / 2, paddingRight: M.right - THUMB / 2 }}>{children}</div>}
    </div>
  );
}
