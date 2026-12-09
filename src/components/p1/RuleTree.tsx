"use client";

import { useState } from "react";
import type { RuleNode } from "@/lib/rules/tree";
import { childrenOf, rootsOf } from "@/lib/rules/tree";

/** Rule sentences are often "Short Label:\n\nSub-label: long explanation…" —
 * pull the leading label out so the tree can show that instead of a mid-sentence
 * truncation, with the full text available on demand. */
function shortLabel(ruleText: string): string {
  const head = ruleText.split(/[:\n]/)[0]?.trim() || ruleText.trim();
  return head.length > 48 ? `${head.slice(0, 48)}…` : head;
}

interface Props {
  rules: RuleNode[];
  source: "dna" | "jigsaw";
  bfsPathIds: Set<string>;
  goldPathIds: Set<string>;
  divergeRuleId: string | null; // the exact node where bfs and gold first differ
  nodeAccuracy: Map<string, { nGold: number; nCorrect: number }>;
  onSelectRule?: (ruleId: string) => void;
  selectedRuleId?: string | null;
}

function accuracyColor(acc: { nGold: number; nCorrect: number } | undefined): string {
  if (!acc || acc.nGold === 0) return "bg-neutral-100 dark:bg-neutral-800";
  const rate = acc.nCorrect / acc.nGold;
  if (rate >= 0.7) return "bg-green-100 dark:bg-green-950";
  if (rate >= 0.4) return "bg-amber-100 dark:bg-amber-950";
  return "bg-red-100 dark:bg-red-950";
}

function Node({
  node,
  rules,
  depth,
  bfsPathIds,
  goldPathIds,
  divergeRuleId,
  nodeAccuracy,
  onSelectRule,
  selectedRuleId,
}: {
  node: RuleNode;
  rules: RuleNode[];
  depth: number;
} & Omit<Props, "rules" | "source">) {
  const children = childrenOf(rules, node.id);
  const isBfs = bfsPathIds.has(node.id);
  const isGold = goldPathIds.has(node.id);
  const isDiverge = divergeRuleId === node.id;
  const acc = nodeAccuracy.get(node.id);
  const label = shortLabel(node.ruleText);
  const hasMore = node.ruleText.trim() !== label.replace(/…$/, "").trim();
  const [expanded, setExpanded] = useState(false);

  return (
    <div style={{ marginLeft: depth * 16 }}>
      <div
        className={`my-0.5 flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm ${accuracyColor(acc)} ${
          selectedRuleId === node.id ? "ring-2 ring-blue-500" : ""
        } ${isDiverge ? "ring-2 ring-red-500" : ""}`}
      >
        <button onClick={() => onSelectRule?.(node.id)} className="min-w-0 flex-1 truncate text-left">
          {label}
        </button>
        {isGold && <span className="shrink-0 rounded bg-blue-600 px-1 text-[10px] text-white">정답</span>}
        {isBfs && <span className="shrink-0 rounded bg-purple-600 px-1 text-[10px] text-white">BFS</span>}
        {acc && acc.nGold > 0 && (
          <span className="ml-auto shrink-0 text-[10px] text-neutral-500">
            {acc.nCorrect}/{acc.nGold}
          </span>
        )}
        {hasMore && (
          <button
            onClick={() => setExpanded((e) => !e)}
            aria-label={expanded ? "전체 문장 접기" : "전체 문장 펼치기"}
            className="shrink-0 rounded px-1 text-[10px] text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
          >
            {expanded ? "▾" : "▸"}
          </button>
        )}
      </div>
      {expanded && (
        <p className="mb-1 ml-2 rounded bg-neutral-50 p-2 text-xs leading-relaxed whitespace-pre-wrap text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
          {node.ruleText}
        </p>
      )}
      {children.map((c) => (
        <Node
          key={c.id}
          node={c}
          rules={rules}
          depth={depth + 1}
          bfsPathIds={bfsPathIds}
          goldPathIds={goldPathIds}
          divergeRuleId={divergeRuleId}
          nodeAccuracy={nodeAccuracy}
          onSelectRule={onSelectRule}
          selectedRuleId={selectedRuleId}
        />
      ))}
    </div>
  );
}

export function RuleTree({ rules, source, ...rest }: Props) {
  const roots = rootsOf(rules, source);
  return (
    <div className="space-y-0.5">
      {roots.map((r) => (
        <Node key={r.id} node={r} rules={rules} depth={0} {...rest} />
      ))}
    </div>
  );
}
