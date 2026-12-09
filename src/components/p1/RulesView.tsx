"use client";

import { useCallback, useState } from "react";
import { useAppStore } from "@/lib/store/useAppStore";
import { useBoundaryCases, useNodeStats, useRules, useTauGrid } from "@/lib/rules/useP1Data";
import { BfsBadge, GoldBadge, RuleTree } from "./RuleTree";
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

  const { data: rules, error: rulesError } = useRules();
  const { data: tauGrid } = useTauGrid();
  const { data: nodeStatsResp } = useNodeStats(tau);

  // The tree can only show one source at a time; "전체 출처"/"ProsocialDialog"
  // fall back to DNA rather than silently splitting state from the global filter.
  const source: "dna" | "jigsaw" = filters.source === "jigsaw" ? "jigsaw" : "dna";
  const split = filters.split === "test" ? "test" : "dev";
  const { data: boundaryCases } = useBoundaryCases(tau, source, split);

  const handleBfsComputed = useCallback((info: typeof overlay) => setOverlay(info), []);

  const nodeAccuracy = new Map(
    (nodeStatsResp?.stats ?? []).map((s) => [s.rule_id, { nGold: s.n_gold, nCorrect: s.n_correct }]),
  );

  if (rulesError) {
    return <div role="alert" className="p-8 text-center text-sm text-status-critical">규칙을 불러오지 못했습니다. {rulesError}</div>;
  }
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

  const selectedRule = filters.ruleId ? rules.find((r) => r.id === filters.ruleId) : undefined;
  const sourceTab = (key: "dna" | "jigsaw", label: string) => (
    <button
      onClick={() => setFilters({ source: key, ruleId: null })}
      aria-pressed={source === key}
      className={`rounded px-2.5 py-1 text-xs transition-colors ${
        source === key
          ? "bg-white font-medium shadow-sm dark:bg-neutral-800"
          : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="h-full overflow-y-auto lg:overflow-hidden">
      <div className="flex flex-col gap-3 p-4 lg:h-full">
        <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-xl font-semibold">P1. 규칙 찾기</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            텍스트를 고르면 BFS가 규칙 트리를 내려가며 고른 경로와 정답 경로를 비교합니다. τ는 다음 단계로
            내려갈 유사도 기준입니다.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[260px_minmax(0,1fr)_340px] xl:grid-cols-[280px_minmax(0,1fr)_380px]">
          {/* left: text picker */}
          <div className="h-[360px] min-h-0 overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50/60 lg:h-auto dark:border-neutral-800 dark:bg-neutral-900/40">
            <TextPicker
              key={`${source}-${split}-${filters.ruleId ?? "all"}`}
              source={source}
              split={split}
              goldRuleId={filters.ruleId}
              selectedId={selectedTextId}
              onSelect={setSelectedTextId}
            />
          </div>

          {/* center: tau control + tree */}
          <div className="flex min-h-0 flex-col gap-3">
            <TauSlider tau={tau} onChange={setTau} tauGrid={tauGrid} source={source} split={split} />

            <section
              aria-labelledby="rule-tree-title"
              className="flex h-[72vh] min-h-0 flex-col gap-3 overflow-y-auto rounded-xl border border-neutral-200 bg-neutral-50/60 p-3 lg:h-auto lg:flex-1 dark:border-neutral-800 dark:bg-neutral-900/40"
            >
              <div className="px-1">
                <div className="flex items-center justify-between gap-2">
                  <h2 id="rule-tree-title" className="text-[15px] font-semibold tracking-tight">
                    규칙 트리
                  </h2>
                  <div role="group" aria-label="규칙 출처" className="flex shrink-0 rounded-md bg-neutral-200/70 p-0.5 dark:bg-neutral-900">
                    {sourceTab("dna", "Do-Not-Answer")}
                    {sourceTab("jigsaw", "Jigsaw")}
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-500">
                  <span className="flex items-center gap-1">
                    <GoldBadge /> 정답 경로
                  </span>
                  <span className="flex items-center gap-1">
                    <BfsBadge /> BFS 경로
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-3 w-4 rounded-sm bg-status-critical/10 ring-1 ring-inset ring-status-critical/60" />
                    갈라진 지점
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="flex h-1 w-6 overflow-hidden rounded-full">
                      <span className="w-1/3 bg-status-critical" />
                      <span className="w-1/3 bg-status-warning" />
                      <span className="w-1/3 bg-status-good" />
                    </span>
                    규칙별 top-1 정확도 (맞힘/정답 · 전체 split)
                  </span>
                </div>
              </div>

              <div className="min-h-[200px] flex-1 overflow-y-auto rounded-lg border border-neutral-200 bg-white p-2 dark:border-neutral-800 dark:bg-neutral-950">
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

              {selectedRule && (
                <div className="flex max-h-[42%] min-h-[120px] flex-col">
                  <RuleNodePanel
                    rule={selectedRule}
                    tau={tau}
                    selectedTextId={selectedTextId}
                    onClose={() => setFilters({ ruleId: null })}
                    onSelectText={setSelectedTextId}
                  />
                </div>
              )}

              {boundaryCases && boundaryCases.length > 0 && (
                <details className="group rounded-lg border border-neutral-200 bg-white text-xs dark:border-neutral-800 dark:bg-neutral-950">
                  <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
                    <span className="text-neutral-400 transition-transform group-open:rotate-90">▸</span>
                    <span className="font-medium">경계 사례</span>
                    <span className="font-mono text-status-warning">{boundaryCases.length}건</span>
                    <span className="truncate text-neutral-500">τ를 조금만 바꿔도 결과가 달라지는 텍스트</span>
                  </summary>
                  <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto border-t border-neutral-200 px-3 py-2 dark:border-neutral-800">
                    {boundaryCases.slice(0, 30).map((b) => (
                      <button
                        key={b.text_id}
                        onClick={() => setSelectedTextId(b.text_id)}
                        className={`rounded border px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                          selectedTextId === b.text_id
                            ? "border-accent/60 bg-accent/10 text-accent"
                            : "border-neutral-200 hover:border-neutral-400 dark:border-neutral-800 dark:hover:border-neutral-600"
                        }`}
                      >
                        {b.text_id}
                      </button>
                    ))}
                    {boundaryCases.length > 30 && (
                      <span className="self-center px-1 text-[11px] text-neutral-500">
                        외 {boundaryCases.length - 30}건
                      </span>
                    )}
                  </div>
                </details>
              )}
            </section>
          </div>

          {/* right: text detail */}
          <div className="min-h-[320px] overflow-y-auto rounded-xl border border-neutral-200 bg-white lg:min-h-0 dark:border-neutral-800 dark:bg-neutral-950">
            {selectedTextId ? (
              <TextDetail key={selectedTextId} textId={selectedTextId} rules={rules} tau={tau} onBfsComputed={handleBfsComputed} />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                <div className="flex flex-col gap-1" aria-hidden>
                  <span className="h-2 w-16 rounded-full bg-accent/40" />
                  <span className="ml-3 h-2 w-14 rounded-full bg-neutral-300 dark:bg-neutral-700" />
                  <span className="ml-6 h-2 w-12 rounded-full bg-neutral-200 dark:bg-neutral-800" />
                </div>
                <p className="max-w-[240px] text-sm leading-relaxed break-keep text-neutral-500">
                  왼쪽에서 텍스트를 선택하면 BFS 경로와 정답 경로를 단계별로 비교합니다.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
