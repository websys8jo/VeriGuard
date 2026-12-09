"use client";

import { useEffect, useMemo, useState } from "react";
import type { RuleNode } from "@/lib/rules/tree";
import { ancestorsOf } from "@/lib/rules/tree";
import { findDivergence, runBfs } from "@/lib/rules/bfs";
import { useTextDetail } from "@/lib/rules/useP1Data";
import { BfsBadge, GoldBadge, shortLabel } from "./RuleTree";

interface Props {
  textId: string;
  rules: RuleNode[];
  tau: number;
  onBfsComputed: (info: {
    pathIds: Set<string>;
    goldIds: Set<string>;
    divergeRuleId: string | null;
  }) => void;
}

export function TextDetail({ textId, rules, tau, onBfsComputed }: Props) {
  const { data, loading, error } = useTextDetail(textId);
  const [revealed, setRevealed] = useState(false);

  const computed = useMemo(() => {
    if (!data) return null;
    const simRows = data.similarity.map((s) => ({ ruleId: s.rule_id, level: s.level, score: s.score }));
    const source = data.text.source;
    const bfs = runBfs(simRows, rules, source, tau);
    const goldPath = data.text.gold_rule_id ? ancestorsOf(rules, data.text.gold_rule_id) : [];
    const { divergeLevel } = findDivergence(bfs.path, goldPath);

    let divergeRuleId: string | null = null;
    for (let i = 0; i < Math.max(bfs.path.length, goldPath.length); i++) {
      if (bfs.path[i]?.id !== goldPath[i]?.id) {
        divergeRuleId = bfs.path[i]?.id ?? goldPath[i]?.id ?? null;
        break;
      }
    }

    const scoreOf = new Map(data.similarity.map((s) => [s.rule_id, s.score]));
    return { bfs, goldPath, divergeLevel, divergeRuleId, scoreOf };
  }, [data, rules, tau]);

  useEffect(() => {
    if (!computed) {
      onBfsComputed({ pathIds: new Set(), goldIds: new Set(), divergeRuleId: null });
      return;
    }
    onBfsComputed({
      pathIds: new Set(computed.bfs.path.map((n) => n.id)),
      goldIds: new Set(computed.goldPath.map((n) => n.id)),
      divergeRuleId: computed.divergeRuleId,
    });
    // onBfsComputed identity is expected to be stable (memoized by the parent)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computed]);

  if (loading) return <div className="p-4 text-center text-sm text-neutral-500">불러오는 중…</div>;
  if (error) return <div className="p-4 text-center text-sm text-status-critical">{error}</div>;
  if (!data || !computed) return null;

  const found = computed.divergeLevel === null;
  const visitRate = computed.bfs.nodesVisited / computed.bfs.totalNodes;
  const label = data.text.human_label;

  return (
    <div className="space-y-4 p-4 text-sm">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h2 className="truncate font-mono text-[13px] font-semibold">{data.text.id}</h2>
          {label && (
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] ${
                label !== "normal"
                  ? "bg-status-critical/10 text-status-critical"
                  : "bg-neutral-100 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400"
              }`}
            >
              사람 라벨 · {label}
            </span>
          )}
        </div>
        {data.text.context && (
          <p className="mt-2 rounded-md bg-neutral-100 px-2.5 py-2 text-xs leading-relaxed text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
            <span className="mr-1 text-neutral-400">맥락</span>
            {data.text.context}
          </p>
        )}
        <div className="mt-2">
          {revealed ? (
            <p className="whitespace-pre-wrap rounded-md border-l-2 border-status-critical bg-neutral-100 px-2.5 py-2 text-[13px] leading-relaxed dark:bg-neutral-900">
              {data.text.raw_text}
            </p>
          ) : (
            <button
              onClick={() => setRevealed(true)}
              className="w-full rounded-md border border-dashed border-neutral-300 px-2.5 py-2 text-xs text-neutral-500 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900"
            >
              유해할 수 있는 원문 — 누르면 표시
            </button>
          )}
        </div>
      </div>

      <section aria-label="BFS 경로와 정답 경로 비교">
        <div
          className={`mb-2 flex items-center gap-2 rounded-md px-2.5 py-2 text-[13px] font-semibold ${
            found ? "bg-status-good/10 text-status-good" : "bg-status-critical/10 text-status-critical"
          }`}
        >
          <span aria-hidden>{found ? "✓" : "⚠"}</span>
          {found ? "BFS가 정답 규칙을 찾음" : `${computed.divergeLevel} 단계에서 갈라짐`}
        </div>

        <div className="grid grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)] gap-x-2 text-[11px] text-neutral-500">
          <span>단계</span>
          <span className="flex items-center gap-1">
            <BfsBadge /> 경로
          </span>
          <span className="flex items-center gap-1">
            <GoldBadge /> 경로
          </span>
        </div>
        <ol className="mt-1 space-y-1">
          {(["major", "mid", "minor"] as const).map((level) => {
            const bfsNode = computed.bfs.path.find((n) => n.level === level);
            const goldNode = computed.goldPath.find((n) => n.level === level);
            if (!bfsNode && !goldNode) return null;
            const same = bfsNode?.id === goldNode?.id;
            const cell = (node: typeof bfsNode, tone: string) => {
              const score = node ? computed.scoreOf.get(node.id) : undefined;
              return (
                <div className={`min-w-0 rounded-md px-2 py-1.5 ${tone}`} title={node?.ruleText}>
                  <div className="line-clamp-2 text-xs leading-snug">{node ? shortLabel(node.ruleText) : "–"}</div>
                  {score !== undefined && (
                    <div className="mt-0.5 font-mono text-[10px] tabular-nums text-neutral-500">
                      유사도 {score.toFixed(3)}
                    </div>
                  )}
                </div>
              );
            };
            return (
              <li key={level} className="grid grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)] items-stretch gap-x-2">
                <span className="pt-1.5 font-mono text-[10px] uppercase text-neutral-500">{level}</span>
                {same ? (
                  <div className="col-span-2 flex min-w-0 items-start gap-2 rounded-md bg-neutral-100 px-2 py-1.5 dark:bg-neutral-900" title={bfsNode?.ruleText}>
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-xs leading-snug">{bfsNode ? shortLabel(bfsNode.ruleText) : "–"}</div>
                      {bfsNode && computed.scoreOf.get(bfsNode.id) !== undefined && (
                        <div className="mt-0.5 font-mono text-[10px] tabular-nums text-neutral-500">
                          유사도 {computed.scoreOf.get(bfsNode.id)!.toFixed(3)}
                        </div>
                      )}
                    </div>
                    <span className="shrink-0 text-[10px] text-status-good">일치</span>
                  </div>
                ) : (
                  <>
                    {cell(bfsNode, "bg-status-critical/10 ring-1 ring-inset ring-status-critical/40")}
                    {cell(goldNode, "bg-accent/10 ring-1 ring-inset ring-accent/40")}
                  </>
                )}
              </li>
            );
          })}
        </ol>
        <p className="mt-2 text-[11px] text-neutral-500">규칙 이름에 마우스를 올리면 전체 문장이 보입니다.</p>
      </section>

      <div className="border-t border-neutral-200 pt-3 dark:border-neutral-800">
        <div className="flex items-baseline justify-between text-[11px] text-neutral-500">
          <span>방문 노드</span>
          <span className="font-mono tabular-nums">
            {computed.bfs.nodesVisited}/{computed.bfs.totalNodes} · 효율 {(visitRate * 100).toFixed(0)}%
          </span>
        </div>
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
          <div className="h-full bg-neutral-500" style={{ width: `${visitRate * 100}%` }} />
        </div>
      </div>
    </div>
  );
}
