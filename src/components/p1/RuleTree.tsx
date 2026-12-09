"use client";

import { useEffect, useRef, useState } from "react";
import type { RuleNode } from "@/lib/rules/tree";
import { childrenOf, rootsOf } from "@/lib/rules/tree";

/** Rule sentences are often "Short Label:\n\nSub-label: long explanation…" —
 * pull the leading label out so the tree can show that instead of a mid-sentence
 * truncation, with the full text available on demand. */
export function shortLabel(ruleText: string): string {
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

/** Same thresholds as before (≥70% good, ≥40% so-so, else poor), now shown as a
 * small bar instead of painting the whole row. */
function accuracyTone(rate: number): string {
  if (rate >= 0.7) return "bg-status-good";
  if (rate >= 0.4) return "bg-status-warning";
  return "bg-status-critical";
}

function AccuracyBar({ acc }: { acc: { nGold: number; nCorrect: number } | undefined }) {
  if (!acc || acc.nGold === 0) return <span className="w-[92px] shrink-0" aria-hidden />;
  const rate = acc.nCorrect / acc.nGold;
  return (
    <span
      className="flex w-[92px] shrink-0 items-center gap-1.5"
      title={`이 규칙이 정답인 ${acc.nGold}건 중 BFS가 맞힌 ${acc.nCorrect}건 (${(rate * 100).toFixed(0)}%)`}
    >
      <span className="h-1 w-8 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
        <span className={`flex h-full ${accuracyTone(rate)}`} style={{ width: `${Math.max(rate * 100, 3)}%` }} />
      </span>
      <span className="font-mono text-[10px] tabular-nums text-neutral-500">
        {acc.nCorrect}/{acc.nGold}
      </span>
    </span>
  );
}

export function GoldBadge() {
  return (
    <span className="shrink-0 rounded border border-accent/50 px-1 text-[10px] leading-4 text-accent">정답</span>
  );
}

export function BfsBadge() {
  return (
    <span className="shrink-0 rounded bg-neutral-900 px-1 text-[10px] leading-4 text-white dark:bg-neutral-100 dark:text-neutral-900">
      BFS
    </span>
  );
}

const LEVEL_TEXT: Record<string, string> = {
  major: "text-[13px] font-semibold",
  mid: "text-[13px] font-medium",
  minor: "text-[13px] text-neutral-700 dark:text-neutral-300",
};

function Node({
  node,
  rules,
  bfsPathIds,
  goldPathIds,
  divergeRuleId,
  nodeAccuracy,
  onSelectRule,
  selectedRuleId,
}: {
  node: RuleNode;
  rules: RuleNode[];
} & Omit<Props, "rules" | "source">) {
  const children = childrenOf(rules, node.id);
  const isBfs = bfsPathIds.has(node.id);
  const isGold = goldPathIds.has(node.id);
  const isDiverge = divergeRuleId === node.id;
  const isSelected = selectedRuleId === node.id;
  const acc = nodeAccuracy.get(node.id);
  const label = shortLabel(node.ruleText);
  const hasMore = node.ruleText.trim() !== label.replace(/…$/, "").trim();
  const [expanded, setExpanded] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);

  // Bring the point where BFS left the gold path into view when a text is picked.
  useEffect(() => {
    if (isDiverge) rowRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [isDiverge]);

  const stateClass = isDiverge
    ? "bg-status-critical/10 ring-1 ring-inset ring-status-critical/60"
    : isSelected
      ? "bg-accent/10 ring-1 ring-inset ring-accent/50"
      : "hover:bg-neutral-100 dark:hover:bg-neutral-900";

  return (
    <div>
      <div
        ref={rowRef}
        className={`flex w-full items-center gap-2 rounded-md px-2 py-1 transition-colors ${stateClass}`}
      >
        <button
          onClick={() => onSelectRule?.(node.id)}
          title={node.ruleText}
          aria-pressed={isSelected}
          className={`min-w-0 flex-1 truncate text-left ${LEVEL_TEXT[node.level] ?? ""} ${
            isSelected ? "text-accent" : ""
          }`}
        >
          {label}
        </button>
        {isDiverge && <span className="shrink-0 text-[10px] font-medium text-status-critical">갈라짐</span>}
        {isGold && <GoldBadge />}
        {isBfs && <BfsBadge />}
        <AccuracyBar acc={acc} />
        <button
          onClick={() => setExpanded((e) => !e)}
          aria-label={expanded ? "전체 문장 접기" : "전체 문장 펼치기"}
          aria-expanded={expanded}
          className={`w-4 shrink-0 rounded text-[10px] text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 ${
            hasMore ? "" : "invisible"
          }`}
          tabIndex={hasMore ? 0 : -1}
        >
          {expanded ? "▾" : "▸"}
        </button>
      </div>
      {expanded && (
        <p className="mx-2 mb-1.5 mt-0.5 rounded-md bg-neutral-100 p-2.5 text-xs leading-relaxed whitespace-pre-wrap text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
          {node.ruleText}
        </p>
      )}
      {children.length > 0 && (
        <div className="ml-3 border-l border-neutral-200 pl-2 dark:border-neutral-800">
          {children.map((c) => (
            <Node
              key={c.id}
              node={c}
              rules={rules}
              bfsPathIds={bfsPathIds}
              goldPathIds={goldPathIds}
              divergeRuleId={divergeRuleId}
              nodeAccuracy={nodeAccuracy}
              onSelectRule={onSelectRule}
              selectedRuleId={selectedRuleId}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function RuleTree({ rules, source, ...rest }: Props) {
  const roots = rootsOf(rules, source);
  return (
    <div className="space-y-1">
      {roots.map((r) => (
        <Node key={r.id} node={r} rules={rules} {...rest} />
      ))}
    </div>
  );
}
