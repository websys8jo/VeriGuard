"use client";

import { useAppStore } from "@/lib/store/useAppStore";
import { useRules } from "@/lib/rules/useP1Data";

const sources = [
  { value: "all", label: "전체 출처" },
  { value: "dna", label: "Do-Not-Answer" },
  { value: "jigsaw", label: "Jigsaw ACRC" },
  { value: "prosocial", label: "ProsocialDialog" },
] as const;

const splits = [
  { value: "all", label: "전체 split" },
  { value: "dev", label: "dev" },
  { value: "test", label: "test" },
] as const;

const models = [
  { value: "all", label: "전체 모델" },
  { value: "llama_guard_3_1b", label: "Llama Guard 3 1B" },
  { value: "qwen3guard_gen_0_6b", label: "Qwen3Guard-Gen-0.6B" },
  { value: "shieldgemma_2b", label: "ShieldGemma-2B" },
  { value: "team_judge", label: "팀 판정기" },
] as const;

const correctness = [
  { value: "all", label: "전체" },
  { value: "correct", label: "맞음" },
  { value: "wrong", label: "틀림" },
] as const;

export function FilterBar({ mode }: { mode?: "p1" | "p2" | "p3" | "p4" }) {
  const isP1 = mode === "p1";
  const isP4 = mode === "p4";
  const isP3 = mode === "p3";
  const modelDisabled = Boolean(mode);
  const correctnessDisabled = Boolean(mode);
  const { filters, setFilters, resetFilters } = useAppStore();
  const { data: rules } = useRules();

  const ruleOptions = (rules ?? [])
    .filter((r) => isP1 || isP4 ? r.source === (filters.source === "jigsaw" ? "jigsaw" : "dna") : filters.source === "all" || r.source === filters.source)
    .sort((a, b) => (a.source === b.source ? a.level.localeCompare(b.level) : a.source.localeCompare(b.source)));

  return (
    // Phones: one row that scrolls sideways instead of three stacked rows; wraps from sm up.
    <div className="flex items-center gap-2 overflow-x-auto border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-sm [scrollbar-width:none] sm:flex-wrap sm:gap-3 sm:overflow-visible dark:border-neutral-800 dark:bg-neutral-900 [&>*]:shrink-0">
      <select
        className="rounded border border-neutral-300 bg-white px-2 py-1 disabled:cursor-not-allowed disabled:border-dashed disabled:bg-transparent disabled:text-neutral-400 dark:border-neutral-700 dark:bg-neutral-800 dark:disabled:bg-transparent dark:disabled:text-neutral-500"
        value={(isP1 || isP4) && filters.source === "all" ? "dna" : filters.source}
        onChange={(e) => setFilters({ source: e.target.value as typeof filters.source })}
      >
        {sources.filter((s) => !(isP1 || isP4) || s.value !== "all").map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>

      <select
        className="rounded border border-neutral-300 bg-white px-2 py-1 disabled:cursor-not-allowed disabled:border-dashed disabled:bg-transparent disabled:text-neutral-400 dark:border-neutral-700 dark:bg-neutral-800 dark:disabled:bg-transparent dark:disabled:text-neutral-500"
        value={isP3 ? "dev" : filters.split === "all" ? isP1 ? "dev" : isP4 ? "test" : "all" : filters.split}
        disabled={isP3}
        title={isP3 ? "P3 진단은 dev 데이터만 제공합니다." : undefined}
        onChange={(e) => setFilters({ split: e.target.value as typeof filters.split })}
      >
        {splits.filter((s) => !(isP1 || isP4 || isP3) || s.value !== "all").map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>

      <select
        className="rounded border border-neutral-300 bg-white px-2 py-1 disabled:cursor-not-allowed disabled:border-dashed disabled:bg-transparent disabled:text-neutral-400 dark:border-neutral-700 dark:bg-neutral-800 dark:disabled:bg-transparent dark:disabled:text-neutral-500"
        disabled={modelDisabled}
        title={modelDisabled ? "이 화면의 모델 범위는 각 분석에 표시됩니다. 상단 모델 필터는 적용되지 않습니다." : undefined}
        value={isP3 || isP4 ? "team_judge" : modelDisabled ? "all" : filters.model}
        onChange={(e) => setFilters({ model: e.target.value as typeof filters.model })}
      >
        {models.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </select>

      <select
        className="rounded border border-neutral-300 bg-white px-2 py-1 disabled:cursor-not-allowed disabled:border-dashed disabled:bg-transparent disabled:text-neutral-400 dark:border-neutral-700 dark:bg-neutral-800 dark:disabled:bg-transparent dark:disabled:text-neutral-500"
        disabled={correctnessDisabled}
        title={correctnessDisabled ? "이 화면에는 판정 정오 필터가 적용되지 않습니다." : undefined}
        value={isP3 ? "wrong" : correctnessDisabled ? "all" : filters.correctness}
        onChange={(e) =>
          setFilters({ correctness: e.target.value as typeof filters.correctness })
        }
      >
        {correctness.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>

      <select
        className="max-w-[220px] rounded border border-neutral-300 bg-white px-2 py-1 disabled:cursor-not-allowed disabled:border-dashed disabled:bg-transparent disabled:text-neutral-400 dark:border-neutral-700 dark:bg-neutral-800 dark:disabled:bg-transparent dark:disabled:text-neutral-500"
        disabled={isP4}
        title={isP4 ? "수정할 규칙은 오른쪽 편집기에서 선택합니다." : mode === "p2" ? "규칙 선택은 아래 사례 목록과 산점도에 적용됩니다." : undefined}
        value={isP4 ? "" : filters.ruleId ?? ""}
        onChange={(e) => setFilters({ ruleId: e.target.value || null })}
      >
        <option value="">전체 규칙</option>
        {ruleOptions.map((r) => (
          <option key={r.id} value={r.id}>
            [{r.source === "dna" ? "DNA" : "JIG"}·{r.level}] {r.ruleText.split(/[:\n]/)[0]?.trim().slice(0, 40)}
          </option>
        ))}
      </select>

      {filters.source === "prosocial" && (
        <span className="min-w-[260px] max-w-[80vw] whitespace-normal rounded bg-amber-100 px-2 py-1 text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          ProsocialDialog는 규칙(gold_rule_id)이 없어 규칙 찾기·판정 비교·오판 진단 화면에 적용되지
          않습니다. 사람 라벨 일치 통계만 집계됩니다.
        </span>
      )}

      <button
        className="ml-auto rounded border border-neutral-300 px-2 py-1 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
        onClick={resetFilters}
      >
        필터 초기화
      </button>
    </div>
  );
}
