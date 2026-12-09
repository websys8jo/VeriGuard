"use client";

import { useMemo, useState } from "react";
import { hierarchy, partition } from "d3-hierarchy";
import { motion } from "framer-motion";
import { BASELINE_MODELS, MODEL_LABELS, type ModelName } from "@/lib/p2/models";
import { diverging, textOn } from "@/lib/p2/colorScale";
import { useHierarchy, type HierarchyNode } from "@/lib/p2/useP2Data";

interface Props {
  split: string;
  source: "dna" | "jigsaw";
  onSourceChange: (source: "dna" | "jigsaw") => void;
  onSelectRule: (ruleId: string) => void;
}

const WIDTH = 620;
const HEIGHT = 380;
const COL_WIDTH = 150;
const GAP = 2;

interface Indexed {
  node: HierarchyNode;
  parentId: string | null;
}

function buildIndex(root: HierarchyNode): Map<string, Indexed> {
  const index = new Map<string, Indexed>();
  function walk(node: HierarchyNode, parentId: string | null) {
    index.set(node.id, { node, parentId });
    node.children?.forEach((c) => walk(c, node.id));
  }
  walk(root, null);
  return index;
}

function pathTo(index: Map<string, Indexed>, id: string): HierarchyNode[] {
  const path: HierarchyNode[] = [];
  let cur: string | null = id;
  while (cur) {
    const entry = index.get(cur);
    if (!entry) break;
    path.unshift(entry.node);
    cur = entry.parentId;
  }
  return path;
}

export function RuleIcicle({ split, source, onSourceChange, onSelectRule }: Props) {
  const [model, setModel] = useState<ModelName>("llama_guard_3_1b");
  const [focusId, setFocusId] = useState<string | null>(null);

  const { data, loading, error } = useHierarchy({ model, split });
  const rootData = data?.sources[source] ?? null;
  const index = useMemo(() => (rootData ? buildIndex(rootData) : null), [rootData]);
  const activeFocusId = focusId && index?.has(focusId) ? focusId : rootData?.id ?? null;
  const focusNode = activeFocusId && index ? index.get(activeFocusId)!.node : null;
  const breadcrumb = activeFocusId && index ? pathTo(index, activeFocusId) : [];

  const nodes = useMemo(() => {
    if (!focusNode) return [];
    const root = hierarchy(focusNode, (d) => d.children).sum((d) =>
      d.children && d.children.length > 0 ? 0 : d.n,
    );
    if ((root.value ?? 0) === 0) return [];
    const columns = root.height + 1;
    const positioned = partition<HierarchyNode>().size([HEIGHT, columns * COL_WIDTH])(root);
    return positioned.descendants();
  }, [focusNode]);

  if (loading) return <div className="p-3 text-center text-xs text-neutral-500">규칙 계층 불러오는 중…</div>;
  if (error) return <div className="p-3 text-center text-xs text-red-600">{error}</div>;

  return (
    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm font-medium">규칙 계층 탐색</div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-lg bg-neutral-100 p-0.5 dark:bg-neutral-900">
            {(["dna", "jigsaw"] as const).map((s) => (
              <button
                key={s}
                onClick={() => {
                  onSourceChange(s);
                  setFocusId(null);
                }}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  source === s
                    ? "bg-white font-medium shadow-sm dark:bg-neutral-700"
                    : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
                }`}
              >
                {s === "dna" ? "Do-Not-Answer" : "Jigsaw"}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5">
            <span className="text-neutral-500">색상 기준</span>
            <select
              className="rounded-md border border-neutral-300 bg-white px-2 py-1 font-medium dark:border-neutral-700 dark:bg-neutral-800"
              value={model}
              onChange={(e) => setModel(e.target.value as ModelName)}
            >
              {BASELINE_MODELS.map((m) => (
                <option key={m} value={m}>
                  {MODEL_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="mb-2 flex items-center gap-1 overflow-x-auto text-[11px] text-neutral-500 dark:text-neutral-400">
        {breadcrumb.map((n, i) => (
          <span key={n.id} className="flex items-center gap-1 whitespace-nowrap">
            {i > 0 && <span className="text-neutral-300 dark:text-neutral-700">/</span>}
            <button
              onClick={() => setFocusId(n.id)}
              className={i === breadcrumb.length - 1 ? "font-medium text-neutral-800 dark:text-neutral-200" : "hover:underline"}
            >
              {n.name}
            </button>
          </span>
        ))}
      </div>

      {nodes.length === 0 ? (
        <div className="py-10 text-center text-xs text-neutral-400">이 모델은 아직 데이터가 없습니다 (준비 중)</div>
      ) : (
        <svg width="100%" height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="overflow-visible">
          {nodes.map((d) => {
            const x = d.y0 ?? 0;
            const y = d.x0 ?? 0;
            const w = Math.max(0, (d.y1 ?? 0) - (d.y0 ?? 0) - GAP);
            const h = Math.max(0, (d.x1 ?? 0) - (d.x0 ?? 0) - GAP);
            const acc = d.data.accuracy;
            const bg = acc !== null ? diverging(acc) : "#e5e5e5";
            const fg = acc !== null ? textOn(bg) : "#737373";
            const clickable = d.data.n > 0;
            const hasChildren = !!d.data.children?.length;

            return (
              <g key={d.data.id}>
                <motion.rect
                  initial={false}
                  animate={{ x, y, width: w, height: h }}
                  transition={{ duration: 0.45, ease: "easeInOut" }}
                  fill={bg}
                  rx={4}
                  className={clickable ? "cursor-pointer" : ""}
                  onClick={() => {
                    if (!clickable) return;
                    if (hasChildren) setFocusId(d.data.id);
                    else onSelectRule(d.data.id);
                  }}
                >
                  <title>
                    {d.data.name} — n={d.data.n}
                    {acc !== null ? `, 일치율 ${(acc * 100).toFixed(0)}%` : ""}
                    {hasChildren ? " (클릭해서 확대)" : " (클릭해서 텍스트 보기)"}
                  </title>
                </motion.rect>
                {w > 28 && h > 14 && (
                  <motion.text
                    initial={false}
                    animate={{ x: x + 6, y: y + h / 2 }}
                    transition={{ duration: 0.45, ease: "easeInOut" }}
                    dy="0.32em"
                    fontSize={11}
                    fill={fg}
                    className="pointer-events-none select-none"
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {w > 90 ? d.data.name.slice(0, Math.floor(w / 6)) : acc !== null ? `${(acc * 100).toFixed(0)}%` : ""}
                  </motion.text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      <div className="mt-1 text-[11px] text-neutral-400">
        칸 크기 = 평가된 텍스트 수, 색 = {MODEL_LABELS[model]}의 사람 라벨 일치율 (빨강 낮음 → 초록 높음). 칸을 클릭하면
        확대되고, 맨 안쪽(소분류) 칸을 클릭하면 아래에 해당 텍스트가 뜹니다.
      </div>
    </div>
  );
}
