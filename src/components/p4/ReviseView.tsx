"use client";

import { useState } from "react";
import { useAppStore } from "@/lib/store/useAppStore";
import { ThresholdExplorer } from "./ThresholdExplorer";
import { RuleRevisionEditor } from "./RuleRevisionEditor";

export function ReviseView() {
  const { filters } = useAppStore();
  // Admin key lives here, in memory only, so switching source/split keeps it.
  const [operatorToken, setOperatorToken] = useState("");

  if (filters.source === "prosocial") {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm text-neutral-500">
        <p className="max-w-md">P4는 team_judge가 판정한 DNA·Jigsaw만 다룹니다. 필터에서 출처를 바꿔주세요.</p>
      </div>
    );
  }

  const source = filters.source === "jigsaw" ? "jigsaw" : "dna";
  const split = filters.split === "dev" ? "dev" : "test";

  return (
    // Stacks below lg so the chart never forces horizontal scroll; side by side
    // (each column scrolling on its own) on presentation-width screens.
    <div className="grid h-full min-h-0 gap-4 overflow-y-auto p-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:overflow-hidden">
      <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto">
        <ThresholdExplorer key={`${source}-${split}`} source={source} split={split} />
      </div>
      <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto">
        <RuleRevisionEditor
          key={`${source}-${split}`}
          source={source}
          split={split}
          operatorToken={operatorToken}
          onOperatorTokenChange={setOperatorToken}
        />
      </div>
    </div>
  );
}
