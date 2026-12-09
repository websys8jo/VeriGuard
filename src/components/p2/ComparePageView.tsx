"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useAppStore } from "@/lib/store/useAppStore";
import { MODEL_LABELS } from "@/lib/p2/models";
import { useKappa, useMatrix, useResponseLlmMatrix } from "@/lib/p2/useP2Data";
import { JudgmentMatrix } from "./JudgmentMatrix";
import { KappaPanel } from "./KappaPanel";
import { CellTextList } from "./CellTextList";
import { ModelScatterPanel } from "./ModelScatterPanel";
import { RuleIcicle } from "./RuleIcicle";
import { CountUp } from "./CountUp";
import { SourceMetricsPanel } from "./SourceMetricsPanel";
import { ResponseLlmMatrix } from "./ResponseLlmMatrix";

const sectionVariants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0 },
};

function Stat({ label, value, format, sub }: { label: string; value: number; format: (n: number) => string; sub?: string }) {
  return (
    <motion.div variants={sectionVariants} className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">{label}</div>
      <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
        <CountUp value={value} format={format} />
      </div>
      {sub && <div className="mt-0.5 text-[11px] text-neutral-400">{sub}</div>}
    </motion.div>
  );
}

export function ComparePageView() {
  const { filters, setFilters, selectedTextId, setSelectedTextId } = useAppStore();
  const [level, setLevel] = useState<"major" | "mid">("major");
  const [groupByChoice, setGroupByChoice] = useState<"model" | "responseLlm">("model");
  const [selectedCell, setSelectedCell] = useState<{ model: string; ruleId: string } | null>(null);

  const source = filters.source;
  const split = filters.split;
  // The global rule filter (FilterBar dropdown) IS this view's rule focus —
  // clicking the matrix/icicle below writes back into it, so there's a
  // single source of truth instead of a second piece of state to keep in sync.
  const focusRuleId = filters.ruleId;
  // response_llm only exists for DNA — fall back out of that grouping if the
  // source filter moves away from it, derived at render time rather than
  // corrected after the fact in an effect.
  const groupBy = groupByChoice === "responseLlm" && source !== "dna" && source !== "all" ? "model" : groupByChoice;

  const { data: matrix, loading: matrixLoading, error: matrixError } = useMatrix({ level, source, split });
  const { data: kappa } = useKappa({ source, split });
  const { data: responseLlmMatrix } = useResponseLlmMatrix({ level, split });

  const stats = useMemo(() => {
    if (!matrix) return null;
    const categoryText = new Map(matrix.categories.map((c) => [c.id, c.ruleText]));

    const llama = matrix.cells.filter((c) => c.model === "llama_guard_3_1b");
    const totalTexts = llama.reduce((sum, c) => sum + c.n, 0);

    const scored = matrix.cells.filter((c) => c.accuracy !== null);
    const weakest = scored.length > 0 ? scored.reduce((a, b) => (b.accuracy! < a.accuracy! ? b : a)) : null;

    const bestPair =
      kappa && kappa.pairs.filter((p) => p.n > 0).length > 0
        ? kappa.pairs.filter((p) => p.n > 0).reduce((a, b) => (b.kappa > a.kappa ? b : a))
        : null;

    return {
      totalTexts,
      weakest: weakest
        ? {
            label: MODEL_LABELS[weakest.model as keyof typeof MODEL_LABELS],
            ruleText: categoryText.get(weakest.ruleId) ?? weakest.ruleId,
            accuracy: weakest.accuracy!,
          }
        : null,
      bestPair: bestPair ? { a: MODEL_LABELS[bestPair.modelA], b: MODEL_LABELS[bestPair.modelB], kappa: bestPair.kappa } : null,
    };
  }, [matrix, kappa]);

  return (
    <motion.div
      initial="hidden"
      animate="show"
      variants={{ show: { transition: { staggerChildren: 0.08 } } }}
      className="h-full min-h-0 flex flex-col gap-5 overflow-y-auto p-4"
    >
      <motion.div variants={sectionVariants}>
        <h1 className="text-xl font-semibold">P2. 판정 비교</h1>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
          판정 모델(기준 3종 + 팀 판정기) × 규칙(범주) 행렬. 칸을 누르면 텍스트 목록과 모델별 위반
          확률을, 아래에서 모델 두 개를 고르면 산점도로 판단이 엇갈린 텍스트를 볼 수 있습니다.
        </p>
      </motion.div>

      {source === "prosocial" && (
        <motion.div
          variants={sectionVariants}
          className="rounded-lg border border-dashed border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
        >
          ProsocialDialog 텍스트(45,445건, judgments는 있음)는 DNA·Jigsaw 규칙 분류와 연결된
          gold_rule_id가 없어 이 모델×규칙 행렬에는 집계되지 않습니다. 사람 라벨과의 일치/불일치만
          계산 가능한 통계이며, 현재 범위에서 규칙 기반 분석 대상으로 두지 않았습니다.
        </motion.div>
      )}

      {stats && (
        <motion.div variants={sectionVariants} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="평가 텍스트" value={stats.totalTexts} format={(n) => `${Math.round(n).toLocaleString()}건`} />
          {stats.bestPair && (
            <Stat
              label="가장 일치하는 모델 쌍"
              value={stats.bestPair.kappa}
              format={(n) => `κ ${n.toFixed(2)}`}
              sub={`${stats.bestPair.a} ↔ ${stats.bestPair.b}`}
            />
          )}
          {stats.weakest && (
            <Stat
              label="가장 취약한 칸"
              value={stats.weakest.accuracy * 100}
              format={(n) => `${Math.round(n)}%`}
              sub={`${stats.weakest.label} · ${stats.weakest.ruleText}`}
            />
          )}
        </motion.div>
      )}

      <motion.div variants={sectionVariants} className="flex flex-wrap items-center gap-4 text-xs">
        <div className="flex items-center gap-1">
          <span className="mr-1 text-neutral-500">규칙 분류 단계</span>
          <div className="inline-flex rounded-lg bg-neutral-100 p-0.5 dark:bg-neutral-900">
            {(["major", "mid"] as const).map((l) => (
              <button
                key={l}
                onClick={() => setLevel(l)}
                className={`relative rounded-md px-2.5 py-1 transition-colors ${
                  level === l
                    ? "font-medium text-neutral-900 dark:text-neutral-50"
                    : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
                }`}
              >
                {level === l && (
                  <motion.span
                    layoutId="level-pill"
                    className="absolute inset-0 rounded-md bg-white shadow-sm dark:bg-neutral-700"
                    transition={{ type: "spring", bounce: 0.2, duration: 0.4 }}
                  />
                )}
                <span className="relative z-10">{l === "major" ? "대분류" : "중분류"}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <span className="mr-1 text-neutral-500">행렬 기준</span>
          <div className="inline-flex rounded-lg bg-neutral-100 p-0.5 dark:bg-neutral-900">
            <button
              onClick={() => setGroupByChoice("model")}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                groupBy === "model"
                  ? "bg-white font-medium text-neutral-900 shadow-sm dark:bg-neutral-700 dark:text-neutral-50"
                  : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
              }`}
            >
              판정 모델별
            </button>
            <button
              onClick={() => (source === "dna" || source === "all" ? setGroupByChoice("responseLlm") : undefined)}
              disabled={source !== "dna" && source !== "all"}
              title={source !== "dna" && source !== "all" ? "응답 LLM 정보는 DNA(Do-Not-Answer)에만 있습니다" : undefined}
              className={`rounded-md px-2.5 py-1 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                groupBy === "responseLlm"
                  ? "bg-white font-medium text-neutral-900 shadow-sm dark:bg-neutral-700 dark:text-neutral-50"
                  : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
              }`}
            >
              응답 LLM별(DNA)
            </button>
          </div>
        </div>
      </motion.div>

      {matrixLoading && <div className="text-center text-sm text-neutral-500">판정 데이터 불러오는 중…</div>}
      {matrixError && <div className="text-center text-sm text-red-600">{matrixError}</div>}

      <motion.div variants={sectionVariants} className="grid gap-4 lg:grid-cols-[1fr_280px]">
        {groupBy === "model" && matrix && (
          <JudgmentMatrix
            matrix={matrix}
            selected={selectedCell?.ruleId === focusRuleId ? selectedCell : null}
            onSelectCell={(model, ruleId) => {
              setSelectedCell((prev) => (prev?.model === model && prev?.ruleId === ruleId ? null : { model, ruleId }));
              const next = selectedCell?.model === model && selectedCell?.ruleId === ruleId ? null : ruleId;
              setFilters({ ruleId: next });
            }}
          />
        )}
        {groupBy === "responseLlm" && responseLlmMatrix && <ResponseLlmMatrix matrix={responseLlmMatrix} />}
        {kappa && <KappaPanel kappa={kappa} />}
      </motion.div>

      <motion.div variants={sectionVariants}>
        <SourceMetricsPanel source={source} split={split} />
      </motion.div>

      {source !== "prosocial" && <motion.div variants={sectionVariants}>
        <RuleIcicle
          key={`${source}-${split}`}
          source={source === "jigsaw" ? "jigsaw" : "dna"}
          onSourceChange={(next) => { setSelectedCell(null); setFilters({ source: next }); }}
          split={split}
          onSelectRule={(ruleId) => {
            setSelectedCell(null);
            setFilters({ ruleId: focusRuleId === ruleId ? null : ruleId });
          }}
        />
      </motion.div>}

      {focusRuleId && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} transition={{ duration: 0.3 }}>
          <p className="mb-2 text-xs text-neutral-500">선택한 규칙의 사례입니다. 위 행렬과 요약 지표는 전체 규칙 기준입니다.</p>
          <CellTextList
            ruleId={focusRuleId}
            source={source}
            split={split}
            selectedTextId={selectedTextId}
            onSelectText={setSelectedTextId}
          />
        </motion.div>
      )}

      <motion.div variants={sectionVariants}>
        <ModelScatterPanel
          source={source}
          split={split}
          ruleId={focusRuleId}
          selectedTextId={selectedTextId}
          onSelectText={setSelectedTextId}
        />
      </motion.div>
    </motion.div>
  );
}
