"use client";

import { useMemo, useRef, useState } from "react";
import type { CoordPoint } from "@/lib/p3/useP3Data";
import { CAUSE_LABELS, type CauseCode } from "@/lib/p3/causes";

const W = 640;
const H = 360;
const M = { top: 10, right: 10, bottom: 10, left: 10 };
const PLOT_W = W - M.left - M.right;
const PLOT_H = H - M.top - M.bottom;

const FILL_CLASS: Record<CauseCode, string> = {
  1: "fill-cause-1",
  2: "fill-cause-2",
  3: "fill-cause-3",
  4: "fill-cause-4",
};

interface Props {
  points: CoordPoint[];
  selectedTextId: string | null;
  onSelectText: (id: string) => void;
  onSelectRegion: (textIds: string[]) => void;
}

/** Embedding map of diagnosed (wrong) texts, colored by cause code. Drag a
 * rectangle to select a region; a plain click selects one point. No charting
 * library — plain SVG + pointer events, same approach as ThresholdCurve. */
export function CauseMap({ points, selectedTextId, onSelectText, onSelectRegion }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ startX: number; startY: number; curX: number; curY: number; moved: boolean } | null>(null);

  const { toSvg, toData } = useMemo(() => {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const minX = xs.length ? Math.min(...xs) : 0;
    const maxX = xs.length ? Math.max(...xs) : 1;
    const minY = ys.length ? Math.min(...ys) : 0;
    const maxY = ys.length ? Math.max(...ys) : 1;
    const padX = (maxX - minX) * 0.06 || 1;
    const padY = (maxY - minY) * 0.06 || 1;
    const dMinX = minX - padX;
    const dMaxX = maxX + padX;
    const dMinY = minY - padY;
    const dMaxY = maxY + padY;
    const spanX = dMaxX - dMinX || 1;
    const spanY = dMaxY - dMinY || 1;

    return {
      toSvg: (x: number, y: number) => ({
        x: M.left + ((x - dMinX) / spanX) * PLOT_W,
        y: M.top + (1 - (y - dMinY) / spanY) * PLOT_H,
      }),
      toData: (svgX: number, svgY: number) => ({
        x: dMinX + ((svgX - M.left) / PLOT_W) * spanX,
        y: dMinY + (1 - (svgY - M.top) / PLOT_H) * spanY,
      }),
    };
  }, [points]);

  const svgPoint = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return { x: ((clientX - rect.left) / rect.width) * W, y: ((clientY - rect.top) / rect.height) * H };
  };

  const handleDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = svgPoint(e.clientX, e.clientY);
    if (!p) return;
    setDrag({ startX: p.x, startY: p.y, curX: p.x, curY: p.y, moved: false });
  };

  const handleMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag || e.buttons !== 1) return;
    const p = svgPoint(e.clientX, e.clientY);
    if (!p) return;
    const moved = drag.moved || Math.hypot(p.x - drag.startX, p.y - drag.startY) > 4;
    setDrag({ ...drag, curX: p.x, curY: p.y, moved });
  };

  const handleUp = () => {
    if (!drag) return;
    if (drag.moved) {
      const x1 = Math.min(drag.startX, drag.curX);
      const x2 = Math.max(drag.startX, drag.curX);
      const y1 = Math.min(drag.startY, drag.curY);
      const y2 = Math.max(drag.startY, drag.curY);
      const d1 = toData(x1, y2); // y flipped, so bottom-left screen corner = (minX, minY) in data space
      const d2 = toData(x2, y1);
      const inRegion = points.filter((pt) => pt.x >= d1.x && pt.x <= d2.x && pt.y >= d1.y && pt.y <= d2.y);
      onSelectRegion(inRegion.map((pt) => pt.textId));
    } else {
      // plain click: nearest point within a small pixel radius
      let nearest: CoordPoint | null = null;
      let nearestDist = Infinity;
      for (const pt of points) {
        const s = toSvg(pt.x, pt.y);
        const dist = Math.hypot(s.x - drag.curX, s.y - drag.curY);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = pt;
        }
      }
      if (nearest && nearestDist < 10) onSelectText(nearest.textId);
    }
    setDrag(null);
  };

  const rect =
    drag && drag.moved
      ? {
          x: Math.min(drag.startX, drag.curX),
          y: Math.min(drag.startY, drag.curY),
          w: Math.abs(drag.curX - drag.startX),
          h: Math.abs(drag.curY - drag.startY),
        }
      : null;

  return (
    <div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-[220px] w-full cursor-crosshair touch-none rounded-lg border border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950"
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerLeave={() => drag && handleUp()}
      >
        {points.map((p) => {
          const s = toSvg(p.x, p.y);
          const isSelected = selectedTextId === p.textId;
          return (
            <circle
              key={p.textId}
              cx={s.x}
              cy={s.y}
              r={isSelected ? 4.5 : 2.5}
              className={`${FILL_CLASS[p.causeCode]} ${isSelected ? "stroke-neutral-900 dark:stroke-white" : ""}`}
              strokeWidth={isSelected ? 1.5 : 0}
              opacity={0.75}
            />
          );
        })}
        {rect && (
          <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} className="fill-accent/10 stroke-accent" strokeWidth={1} strokeDasharray="3 3" />
        )}
      </svg>
      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
        {([1, 2, 3, 4] as const).map((c) => (
          <span key={c} className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${FILL_CLASS[c].replace("fill-", "bg-")}`} />
            {CAUSE_LABELS[c]}
          </span>
        ))}
        <span className="text-neutral-400">드래그로 영역 선택 · 클릭으로 글 하나 선택</span>
      </div>
    </div>
  );
}
