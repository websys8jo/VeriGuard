"use client";

import { useState } from "react";
import type { RuleNode } from "@/lib/rules/tree";
import { useRuleTexts, useTexts } from "@/lib/rules/useP1Data";
import { BfsBadge, GoldBadge, shortLabel } from "./RuleTree";

interface Props {
  rule: RuleNode;
  tau: number;
  selectedTextId?: string | null;
  onClose: () => void;
  onSelectText: (id: string) => void;
}

function IdList({
  ids,
  selectedTextId,
  onSelectText,
}: {
  ids: string[] | undefined;
  selectedTextId?: string | null;
  onSelectText: (id: string) => void;
}) {
  if (!ids) return <div className="py-2 text-[11px] text-neutral-500">불러오는 중…</div>;
  if (ids.length === 0) return <div className="py-2 text-[11px] text-neutral-500">없음</div>;
  return (
    <div className="flex flex-wrap gap-1">
      {ids.map((id) => (
        <button
          key={id}
          onClick={() => onSelectText(id)}
          className={`rounded border px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
            selectedTextId === id
              ? "border-accent/60 bg-accent/10 text-accent"
              : "border-neutral-200 bg-white hover:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-950 dark:hover:border-neutral-600"
          }`}
        >
          {id}
        </button>
      ))}
    </div>
  );
}

export function RuleNodePanel({ rule, tau, selectedTextId, onClose, onSelectText }: Props) {
  const { data: goldTextsResp } = useTexts({ source: rule.source, goldRuleId: rule.id, limit: 50 });
  const goldTexts = goldTextsResp?.items;
  const { data: foundResp } = useRuleTexts(rule.id, tau);
  const [showFull, setShowFull] = useState(false);

  return (
    <section
      aria-label="선택한 규칙"
      className="flex min-h-0 flex-col rounded-lg border border-accent/40 bg-white dark:bg-neutral-950"
    >
      <div className="flex items-start gap-2 border-b border-neutral-200 px-3 py-2 dark:border-neutral-800">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-[10px] uppercase text-neutral-500">{rule.level}</span>
            <h3 className="truncate text-[13px] font-semibold">{shortLabel(rule.ruleText)}</h3>
          </div>
          <p
            className={`mt-0.5 text-[11px] leading-relaxed whitespace-pre-wrap text-neutral-500 ${
              showFull ? "" : "line-clamp-1"
            }`}
          >
            {rule.ruleText}
          </p>
        </div>
        <button
          onClick={() => setShowFull((v) => !v)}
          className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-900"
        >
          {showFull ? "접기" : "전문"}
        </button>
        <button
          onClick={onClose}
          aria-label="규칙 선택 해제"
          className="shrink-0 rounded px-1.5 py-0.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-900 dark:hover:text-neutral-200"
        >
          ✕
        </button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] text-neutral-500">
            <GoldBadge /> 이 규칙이 정답인 텍스트
            <span className="font-mono">{goldTexts ? goldTexts.length : "…"}</span>
          </div>
          <IdList
            ids={goldTexts?.slice(0, 20).map((t) => t.id)}
            selectedTextId={selectedTextId}
            onSelectText={onSelectText}
          />
        </div>
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] text-neutral-500">
            <BfsBadge /> BFS가 찾은 텍스트 · τ={tau.toFixed(2)}
            <span className="font-mono">{foundResp ? foundResp.texts.length : "…"}</span>
          </div>
          <IdList
            ids={foundResp?.texts.slice(0, 20).map((t) => t.id)}
            selectedTextId={selectedTextId}
            onSelectText={onSelectText}
          />
        </div>
      </div>
    </section>
  );
}
