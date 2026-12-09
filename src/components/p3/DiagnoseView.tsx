"use client";

import { useMemo, useState } from "react";
import { useAppStore } from "@/lib/store/useAppStore";
import { useCoords, useDiagnoses } from "@/lib/p3/useP3Data";
import { useRules } from "@/lib/rules/useP1Data";
import { CAUSE_BG_CLASS, CAUSE_LABELS, type CauseCode, type K } from "@/lib/p3/causes";
import { CauseDistribution } from "./CauseDistribution";
import { DiagnosisList } from "./DiagnosisList";
import { DiagnosisDetail } from "./DiagnosisDetail";
import { CauseMap } from "./CauseMap";

function SelectionSummary({
  textIds,
  points,
  ruleTextById,
  onClear,
}: {
  textIds: string[];
  points: { textId: string; causeCode: CauseCode; goldRuleId: string }[];
  ruleTextById: Map<string, string>;
  onClear: () => void;
}) {
  const selected = points.filter((p) => textIds.includes(p.textId));
  const causeCounts: Record<CauseCode, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const ruleCounts = new Map<string, number>();
  for (const p of selected) {
    causeCounts[p.causeCode] += 1;
    ruleCounts.set(p.goldRuleId, (ruleCounts.get(p.goldRuleId) ?? 0) + 1);
  }
  const topRules = [...ruleCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const total = selected.length;

  return (
    <div className="rounded-xl border border-neutral-200 p-3 text-xs dark:border-neutral-800">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-medium">선택 영역 ({total}건)</span>
        <button onClick={onClear} className="text-neutral-400 hover:text-neutral-600">
          선택 해제
        </button>
      </div>
      {total === 0 ? (
        <div className="py-6 text-center text-neutral-400">지도에서 영역을 드래그해 선택하세요.</div>
      ) : (
        <>
          <div className="mb-1 text-neutral-500">원인 분포</div>
          <div className="flex h-5 gap-0.5">
            {([1, 2, 3, 4] as const)
              .filter((c) => causeCounts[c] > 0)
              .map((c) => (
                <div
                  key={c}
                  title={`${CAUSE_LABELS[c]}: ${causeCounts[c]}건`}
                  style={{ flexGrow: causeCounts[c], flexBasis: 0 }}
                  className={`${CAUSE_BG_CLASS[c]} min-w-[2px] rounded-sm`}
                />
              ))}
          </div>
          <div className="mt-3 text-neutral-500">빈출 규칙 top 5</div>
          <ul className="mt-1 space-y-1">
            {topRules.map(([ruleId, count]) => (
              <li key={ruleId} className="flex justify-between gap-2">
                <span className="truncate text-neutral-700 dark:text-neutral-300">{ruleTextById.get(ruleId) ?? ruleId}</span>
                <span className="shrink-0 font-mono text-neutral-400">{count}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function DiagnoseView() {
  const { filters, selectedTextId, setSelectedTextId } = useAppStore();
  const [k, setK] = useState<K>(5);
  const [cause, setCause] = useState<CauseCode | null>(null);
  const [selectedRegion, setSelectedRegion] = useState<string[]>([]);

  // diagnoses only cover dev (P3 scope per shared_outputs/p3/README.md)
  const { data: summaryData } = useDiagnoses({ source: filters.source, k, cause: null });
  const { data: coordsData } = useCoords({ source: filters.source, k });
  const { data: rules } = useRules();
  const ruleTextById = useMemo(() => new Map((rules ?? []).map((r) => [r.id, r.ruleText])), [rules]);

  if (filters.source === "prosocial") {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm text-neutral-500">
        <p className="max-w-md">
          ProsocialDialog는 규칙 기반 정답(gold_rule_id)이 없어 오판 진단(P3) 대상이 아닙니다. 필터에서
          출처를 바꿔주세요.
        </p>
      </div>
    );
  }

  if (filters.split === "test") {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm text-neutral-500">
        <p className="max-w-md">P3 진단은 dev split만 다룹니다. 필터에서 split을 &quot;전체&quot; 또는 &quot;dev&quot;로 바꿔주세요.</p>
      </div>
    );
  }

  const points = coordsData?.points ?? [];

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-hidden p-4">
      <div className="grid shrink-0 gap-4 lg:grid-cols-[1fr_300px]">
        <div>
          <div className="mb-1.5 text-xs font-medium text-neutral-500">오판 지도 (dev, 임베딩 좌표)</div>
          <CauseMap
            points={points}
            selectedTextId={selectedTextId}
            onSelectText={setSelectedTextId}
            onSelectRegion={setSelectedRegion}
          />
        </div>
        <SelectionSummary textIds={selectedRegion} points={points} ruleTextById={ruleTextById} onClear={() => setSelectedRegion([])} />
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[1fr_1fr_360px] gap-4">
        <div className="min-h-0 overflow-y-auto">
          <CauseDistribution
            summary={summaryData?.summary ?? null}
            k={k}
            onKChange={setK}
            selectedCause={cause}
            onSelectCause={setCause}
          />
        </div>

        <div className="min-h-0 overflow-hidden">
          <DiagnosisList
            source={filters.source}
            k={k}
            cause={cause}
            ruleId={filters.ruleId}
            selectedTextId={selectedTextId}
            onSelectText={setSelectedTextId}
          />
        </div>

        <div className="flex min-h-0 flex-col overflow-y-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
          {selectedTextId ? (
            <DiagnosisDetail textId={selectedTextId} />
          ) : (
            <div className="flex flex-1 items-center justify-center p-4 text-center text-sm text-neutral-500">
              왼쪽 목록에서 글을 선택하세요.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
