"use client";

import { useAppStore } from "@/lib/store/useAppStore";
import { ThresholdExplorer } from "./ThresholdExplorer";
import { RuleRevisionEditor } from "./RuleRevisionEditor";

export function ReviseView() {
  const { filters } = useAppStore();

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
    <div className="grid h-full min-h-0 grid-cols-[1.4fr_1fr] gap-4 p-4">
      <div className="min-h-0 overflow-y-auto">
        <ThresholdExplorer source={source} split={split} />
      </div>
      <div className="min-h-0 overflow-y-auto">
        <RuleRevisionEditor />
      </div>
    </div>
  );
}
