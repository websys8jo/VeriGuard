"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CoordPoint } from "@/lib/p3/useP3Data";
import { CAUSE_LABELS, type CauseCode } from "@/lib/p3/causes";

/** A rectangle in *data* (embedding) coordinates. Kept in data space rather than
 * pixels so the selection stays glued to the same points when the map resizes. */
export interface MapRegion {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

export function pointsInRegion(points: CoordPoint[], r: MapRegion | null): CoordPoint[] {
  if (!r) return [];
  return points.filter((p) => p.x >= r.x1 && p.x <= r.x2 && p.y >= r.y1 && p.y <= r.y2);
}

const FILL_CLASS: Record<CauseCode, string> = {
  1: "fill-cause-1",
  2: "fill-cause-2",
  3: "fill-cause-3",
  4: "fill-cause-4",
};

const PAD = 14; // px inside the frame, so edge points are never clipped
const CLICK_RADIUS = 10; // px
const DRAG_THRESHOLD = 4; // px

interface Props {
  points: CoordPoint[];
  loading?: boolean;
  region: MapRegion | null;
  selectedTextId: string | null;
  onSelectText: (id: string) => void;
  onRegionChange: (region: MapRegion | null) => void;
}

/** Embedding map of diagnosed (wrong) texts, colored by cause code. Drag a
 * rectangle to select a region; a plain click selects one point. Plain SVG +
 * pointer events. X and Y share one scale, so the UMAP layout is not stretched. */
export function CauseMap({ points, loading = false, region, selectedTextId, onSelectText, onRegionChange }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [drag, setDrag] = useState<{ sx: number; sy: number; cx: number; cy: number; moved: boolean } | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);

  // Draw in real pixels (viewBox = measured size): dot radii stay constant and
  // pointer → SVG mapping is a plain offset, at any container size.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize(width > 0 && height > 0 ? { w: width, h: height } : null);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = useMemo(() => {
    if (!size || points.length === 0) return null;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    const plotW = size.w - PAD * 2;
    const plotH = size.h - PAD * 2;
    // One factor for both axes: equal units per pixel horizontally and vertically.
    const k = Math.min(plotW / spanX, plotH / spanY);
    const offX = PAD + (plotW - spanX * k) / 2;
    const offY = PAD + (plotH - spanY * k) / 2;
    return {
      toPx: (x: number, y: number) => ({ x: offX + (x - minX) * k, y: offY + (maxY - y) * k }),
      toData: (px: number, py: number) => ({ x: minX + (px - offX) / k, y: maxY - (py - offY) / k }),
    };
  }, [size, points]);

  const projected = useMemo(() => {
    if (!scale) return [];
    return points.map((p) => ({ p, ...scale.toPx(p.x, p.y) }));
  }, [points, scale]);

  const inside = useMemo(() => new Set(pointsInRegion(points, region).map((p) => p.textId)), [points, region]);

  const localPoint = (e: React.PointerEvent) => {
    const rect = boxRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const nearestTo = (x: number, y: number) => {
    let best: (typeof projected)[number] | null = null;
    let bestDist = Infinity;
    for (const q of projected) {
      const d = Math.hypot(q.x - x, q.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = q;
      }
    }
    return best && bestDist <= CLICK_RADIUS ? best : null;
  };

  const handleDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || !scale) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = localPoint(e);
    setDrag({ sx: p.x, sy: p.y, cx: p.x, cy: p.y, moved: false });
  };

  const handleMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = localPoint(e);
    if (!drag) {
      setHoverId(nearestTo(p.x, p.y)?.p.textId ?? null);
      return;
    }
    const cx = Math.max(0, Math.min(size?.w ?? 0, p.x));
    const cy = Math.max(0, Math.min(size?.h ?? 0, p.y));
    const moved = drag.moved || Math.hypot(cx - drag.sx, cy - drag.sy) > DRAG_THRESHOLD;
    setDrag({ ...drag, cx, cy, moved });
  };

  const handleUp = () => {
    if (!drag || !scale) return;
    if (drag.moved) {
      const a = scale.toData(Math.min(drag.sx, drag.cx), Math.max(drag.sy, drag.cy)); // bottom-left
      const b = scale.toData(Math.max(drag.sx, drag.cx), Math.min(drag.sy, drag.cy)); // top-right
      onRegionChange({ x1: a.x, x2: b.x, y1: a.y, y2: b.y });
    } else {
      const hit = nearestTo(drag.cx, drag.cy);
      if (hit) onSelectText(hit.p.textId);
    }
    setDrag(null);
  };

  // Pixel rect for the live drag, or the committed region projected back.
  let rect: { x: number; y: number; w: number; h: number; live: boolean } | null = null;
  if (drag?.moved) {
    rect = {
      x: Math.min(drag.sx, drag.cx),
      y: Math.min(drag.sy, drag.cy),
      w: Math.abs(drag.cx - drag.sx),
      h: Math.abs(drag.cy - drag.sy),
      live: true,
    };
  } else if (region && scale) {
    const tl = scale.toPx(region.x1, region.y2);
    const br = scale.toPx(region.x2, region.y1);
    rect = { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y, live: false };
  }

  const hasRegion = region !== null && !drag?.moved;
  // Draw order: context dots, then selected-region dots, then the opened text on top.
  const ordered = hasRegion
    ? [...projected.filter((q) => !inside.has(q.p.textId)), ...projected.filter((q) => inside.has(q.p.textId))]
    : projected;
  const focus = projected.find((q) => q.p.textId === selectedTextId) ?? null;
  const hover = hoverId && hoverId !== selectedTextId ? projected.find((q) => q.p.textId === hoverId) ?? null : null;

  return (
    <div
      ref={boxRef}
      className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950"
    >
      {size && (
        <svg
          width={size.w}
          height={size.h}
          viewBox={`0 0 ${size.w} ${size.h}`}
          role="img"
          aria-label={`오판 지도: 점 ${points.length}개${region ? `, 선택 영역 ${inside.size}개` : ""}`}
          className={`absolute inset-0 touch-none select-none ${hover ? "cursor-pointer" : "cursor-crosshair"}`}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={() => setDrag(null)}
          onPointerLeave={() => setHoverId(null)}
        >
          {ordered.map(({ p, x, y }) => {
            const isIn = inside.has(p.textId);
            const dimmed = hasRegion && !isIn;
            return (
              <circle
                key={p.textId}
                cx={x}
                cy={y}
                r={hasRegion && isIn ? 3.4 : 2.8}
                className={`${FILL_CLASS[p.causeCode]} ${hasRegion && isIn ? "stroke-white dark:stroke-neutral-950" : ""}`}
                strokeWidth={hasRegion && isIn ? 0.8 : 0}
                opacity={dimmed ? 0.13 : hasRegion ? 0.95 : 0.72}
                style={dimmed ? { filter: "saturate(0.2)" } : undefined}
              />
            );
          })}

          {rect && (
            <rect
              x={rect.x}
              y={rect.y}
              width={Math.max(rect.w, 1)}
              height={Math.max(rect.h, 1)}
              rx={3}
              className="fill-accent/5 stroke-accent"
              strokeWidth={1.5}
              strokeDasharray={rect.live ? "4 3" : undefined}
              pointerEvents="none"
            />
          )}

          {hover && (
            <circle cx={hover.x} cy={hover.y} r={6} fill="none" className="stroke-neutral-500" strokeWidth={1.25} pointerEvents="none" />
          )}
          {focus && (
            <g pointerEvents="none">
              <circle cx={focus.x} cy={focus.y} r={8} fill="none" className="stroke-neutral-900 dark:stroke-white" strokeWidth={1.75} />
              <circle cx={focus.x} cy={focus.y} r={3.6} className={FILL_CLASS[focus.p.causeCode]} />
            </g>
          )}
        </svg>
      )}

      {hover && (
        <div
          className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-neutral-200 bg-white/95 px-2 py-1 text-[11px] shadow-sm dark:border-neutral-700 dark:bg-neutral-900/95"
          style={{
            left: hover.x,
            top: hover.y,
            transform: `translate(${hover.x > (size?.w ?? 0) - 160 ? "calc(-100% - 10px)" : "10px"}, -50%)`,
          }}
        >
          <span className="font-mono text-neutral-500">{hover.p.textId}</span>
          <span className="ml-2 text-neutral-800 dark:text-neutral-200">{CAUSE_LABELS[hover.p.causeCode]}</span>
        </div>
      )}

      {points.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-neutral-400">
          {loading ? "지도 좌표를 불러오는 중…" : "이 조건에 표시할 좌표가 없습니다."}
        </div>
      )}
    </div>
  );
}
