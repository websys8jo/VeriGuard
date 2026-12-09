"use client";

import { motion } from "framer-motion";
import type { ResponseLlmMatrixResponse } from "@/lib/p2/useP2Data";
import { Heatmap, HeatmapLegend, type HeatCell } from "./Heatmap";

export function ResponseLlmMatrix({ matrix }: { matrix: ResponseLlmMatrixResponse }) {
  const cellByKey = new Map(matrix.cells.map((c) => [`${c.responseLlm}\u0000${c.ruleId}`, c]));
  const rows = matrix.responseLlms.map((llm) => ({ id: llm, label: llm }));
  const cols = matrix.categories.map((c) => ({ id: c.id, label: c.ruleText, badge: c.source }));

  function cell(llm: string, ruleId: string): HeatCell | undefined {
    const c = cellByKey.get(`${llm}\u0000${ruleId}`);
    if (!c || c.accuracy === null) return { value: null, display: "–" };
    const errorRate = 1 - c.accuracy;
    return {
      value: c.accuracy,
      display: `${Math.round(errorRate * 100)}%`,
      sub: `${c.nWrong}/${c.nLabeled}건`,
      title: `${llm}의 응답 · 오판 ${c.nWrong}건 / 평가 ${c.nLabeled}건 · 오판율 ${Math.round(errorRate * 100)}%`,
    };
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-neutral-50 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-900/60">
        <div className="text-sm font-medium">응답 LLM × 규칙 행렬 (팀 판정기, DNA만)</div>
        <HeatmapLegend lowLabel="오판율 높음" highLabel="오판율 낮음" caption="칸 숫자 = 오판율 · 색 = 정확도" />
      </div>
      <div className="overflow-x-auto p-3">
        <Heatmap rows={rows} cols={cols} cornerLabel="응답 LLM \ 규칙" cell={cell} rowHeaderWidth={110} minColWidth={100} cellHeight={64} />
      </div>
    </motion.div>
  );
}
