"use client";

import { useAppStore } from "@/lib/store/useAppStore";
import { ThresholdExplorer } from "./ThresholdExplorer";
import { RuleRevisionEditor } from "./RuleRevisionEditor";

export function ReviseView() {
  const { filters } = useAppStore();

  if (filters.source === "prosocial") {
    return (
      <div className="p-8 text-sm text-neutral-500">
        P4는 team_judge가 판정한 DNA·Jigsaw만 다룹니다. 필터에서 출처를 바꿔주세요.
      </div>
    );
  }

  const source = filters.source === "jigsaw" ? "jigsaw" : "dna";
  const split = filters.split === "dev" ? "dev" : "test";

  return (
    <div className="grid h-full grid-cols-[1.4fr_1fr] gap-4 overflow-y-auto p-4">
      <ThresholdExplorer source={source} split={split} />
      <RuleRevisionEditor />
    </div>
  );
}
