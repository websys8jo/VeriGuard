"use client";

import { useCallback, useState } from "react";
import { useAppStore } from "@/lib/store/useAppStore";
import { useBoundaryCases, useNodeStats, useRules, useTauGrid } from "@/lib/rules/useP1Data";
import { RuleTree } from "./RuleTree";
import { RuleNodePanel } from "./RuleNodePanel";
import { TauSlider } from "./TauSlider";
import { TextPicker } from "./TextPicker";
import { TextDetail } from "./TextDetail";

export function RulesView() {
  const { filters, setFilters, selectedTextId, setSelectedTextId } = useAppStore();
  // Confirmed grid value from the 12/04 PPT (top-1 28.11%) — not the sweep's default 0.
  const [tau, setTau] = useState(0.02);
  const [overlay, setOverlay] = useState<{
    pathIds: Set<string>;
    goldIds: Set<string>;
    divergeRuleId: string | null;
  }>({ pathIds: new Set(), goldIds: new Set(), divergeRuleId: null });

  const { data: rules } = useRules();
  const { data: tauGrid } = useTauGrid();
  const { data: nodeStatsResp } = useNodeStats(tau);
  const { data: boundaryCases } = useBoundaryCases(tau);

  // The tree can only show one source at a time; "전체 출처"/"ProsocialDialog"
  // fall back to DNA rather than silently splitting state from the global filter.
  const source: "dna" | "jigsaw" = filters.source === "jigsaw" ? "jigsaw" : "dna";
  const split = filters.split === "test" ? "test" : "dev";

  const handleBfsComputed = useCallback((info: typeof overlay) => setOverlay(info), []);

  const nodeAccuracy = new Map(
    (nodeStatsResp?.stats ?? []).map((s) => [s.rule_id, { nGold: s.n_gold, nCorrect: s.n_correct }]),
  );

  if (!rules) {
    return <div className="flex h-full items-center justify-center p-8 text-center text-sm text-neutral-500">규칙 트리 불러오는 중…</div>;
  }

  if (filters.source === "prosocial") {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm text-neutral-500">
        <p className="max-w-md">
          ProsocialDialog 텍스트는 DNA·Jigsaw 규칙 트리에 연결된 <code>gold_rule_id</code>가 없어
          규칙 찾기(P1) 대상이 아닙니다. 위 필터에서 출처를 &quot;Do-Not-Answer&quot; 또는
          &quot;Jigsaw ACRC&quot;로 바꿔주세요.
        </p>
      </div>
    );
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-[280px_1fr_360px] gap-4 p-4">
      {/* left: text picker */}
      <div className="min-h-0 overflow-hidden rounded border border-neutral-200 dark:border-neutral-800">
        <TextPicker
          source={filters.source !== "all" ? filters.source : undefined}
          split={filters.split !== "all" ? filters.split : undefined}
          goldRuleId={filters.ruleId}
          selectedId={selectedTextId}
          onSelect={setSelectedTextId}
        />
      </div>

      {/* center: tree + tau slider */}
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
        <TauSlider tau={tau} onChange={setTau} tauGrid={tauGrid} source={source} split={split} />

        <div className="flex gap-2 text-xs">
          <button
            onClick={() => setFilters({ source: "dna", ruleId: null })}
            className={`rounded px-2 py-1 ${source === "dna" ? "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-black" : "bg-neutral-100 dark:bg-neutral-800"}`}
          >
            Do-Not-Answer
          </button>
          <button
            onClick={() => setFilters({ source: "jigsaw", ruleId: null })}
            className={`rounded px-2 py-1 ${source === "jigsaw" ? "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-black" : "bg-neutral-100 dark:bg-neutral-800"}`}
          >
            Jigsaw
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto rounded border border-neutral-200 p-2 dark:border-neutral-800">
          <RuleTree
            rules={rules}
            source={source}
            bfsPathIds={selectedTextId ? overlay.pathIds : new Set()}
            goldPathIds={selectedTextId ? overlay.goldIds : new Set()}
            divergeRuleId={selectedTextId ? overlay.divergeRuleId : null}
            nodeAccuracy={nodeAccuracy}
            onSelectRule={(ruleId) => setFilters({ ruleId })}
            selectedRuleId={filters.ruleId}
          />
        </div>

        {filters.ruleId &&
          (() => {
            const selectedRule = rules.find((r) => r.id === filters.ruleId);
            if (!selectedRule) return null;
            return (
              <RuleNodePanel
                rule={selectedRule}
                tau={tau}
                onClose={() => setFilters({ ruleId: null })}
                onSelectText={setSelectedTextId}
              />
            );
          })()}

        {boundaryCases && boundaryCases.length > 0 && (
          <div className="rounded border border-amber-200 p-2 text-xs dark:border-amber-900">
            <div className="mb-1 font-medium">
              경계 사례 ({boundaryCases.length}건) — τ를 조금만 바꿔도 결과가 달라지는 텍스트
            </div>
            <div className="flex flex-wrap gap-1">
              {boundaryCases.slice(0, 30).map((b) => (
                <button
                  key={b.text_id}
                  onClick={() => setSelectedTextId(b.text_id)}
                  className="rounded bg-amber-100 px-1.5 py-0.5 font-mono hover:bg-amber-200 dark:bg-amber-950 dark:hover:bg-amber-900"
                >
                  {b.text_id}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* right: text detail */}
      <div className="min-h-0 overflow-y-auto rounded border border-neutral-200 dark:border-neutral-800">
        {selectedTextId ? (
          <TextDetail textId={selectedTextId} rules={rules} tau={tau} onBfsComputed={handleBfsComputed} />
        ) : (
          <div className="flex h-full items-center justify-center p-4 text-center text-sm text-neutral-500">왼쪽에서 텍스트를 선택하세요.</div>
        )}
      </div>
    </div>
  );
}
