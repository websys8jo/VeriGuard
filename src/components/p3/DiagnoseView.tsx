"use client";

import { useState } from "react";
import { useAppStore } from "@/lib/store/useAppStore";
import { useDiagnoses } from "@/lib/p3/useP3Data";
import type { CauseCode, K } from "@/lib/p3/causes";
import { CauseDistribution } from "./CauseDistribution";
import { DiagnosisList } from "./DiagnosisList";
import { DiagnosisDetail } from "./DiagnosisDetail";

export function DiagnoseView() {
  const { filters, selectedTextId, setSelectedTextId } = useAppStore();
  const [k, setK] = useState<K>(5);
  const [cause, setCause] = useState<CauseCode | null>(null);

  // diagnoses only cover dev (P3 scope per shared_outputs/p3/README.md)
  const { data: summaryData } = useDiagnoses({ source: filters.source, k, cause: null });

  if (filters.split === "test") {
    return (
      <div className="p-8 text-sm text-neutral-500">
        P3 진단은 dev split만 다룹니다. 필터에서 split을 &quot;전체&quot; 또는 &quot;dev&quot;로 바꿔주세요.
      </div>
    );
  }

  return (
    <div className="grid h-full grid-cols-[1fr_1fr_360px] gap-4 p-4">
      <div className="overflow-y-auto">
        <CauseDistribution
          summary={summaryData?.summary ?? null}
          k={k}
          onKChange={setK}
          selectedCause={cause}
          onSelectCause={setCause}
        />
      </div>

      <div className="overflow-hidden">
        <DiagnosisList
          source={filters.source}
          k={k}
          cause={cause}
          ruleId={filters.ruleId}
          selectedTextId={selectedTextId}
          onSelectText={setSelectedTextId}
        />
      </div>

      <div className="overflow-y-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
        {selectedTextId ? (
          <DiagnosisDetail textId={selectedTextId} />
        ) : (
          <div className="p-4 text-sm text-neutral-500">왼쪽 목록에서 글을 선택하세요.</div>
        )}
      </div>
    </div>
  );
}
