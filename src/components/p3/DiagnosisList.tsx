"use client";

import { CAUSE_BG_CLASS, CAUSE_LABELS, type CauseCode, type K } from "@/lib/p3/causes";
import { useDiagnoses } from "@/lib/p3/useP3Data";
import { useRules } from "@/lib/rules/useP1Data";
import { ancestorsOf } from "@/lib/rules/tree";

interface Props {
  source: string;
  k: K;
  cause: CauseCode | null;
  ruleId: string | null;
  selectedTextId: string | null;
  onSelectText: (id: string) => void;
}

function LabelChip({ label }: { label: string }) {
  const isViolation = label === "violation";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
        isViolation ? "bg-status-critical/10 text-status-critical" : "bg-status-good/10 text-status-good"
      }`}
    >
      {label}
    </span>
  );
}

export function DiagnosisList({ source, k, cause, ruleId, selectedTextId, onSelectText }: Props) {
  const { data, loading, error } = useDiagnoses({ source, k, cause });
  const { data: rules } = useRules();

  if (loading) return <div className="p-3 text-center text-xs text-neutral-500">불러오는 중…</div>;
  if (error) return <div className="p-3 text-center text-xs text-red-600">{error}</div>;
  if (!data) return null;

  const items = ruleId ? data.items.filter((it) => ancestorsOf(rules ?? [], it.goldRuleId).some((r) => r.id === ruleId)) : data.items;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
      <div className="border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-medium dark:border-neutral-800 dark:bg-neutral-900/60">
        틀린 글 <span className="font-mono tabular-nums text-neutral-500">({items.length}건)</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="sticky top-0 z-10 bg-neutral-50 text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
              <th className="p-2 text-left font-normal">text_id</th>
              <th className="p-2 text-left font-normal">원인</th>
              <th className="p-2 text-left font-normal">사람</th>
              <th className="p-2 text-left font-normal">팀 판정기</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr
                key={item.textId}
                onClick={() => onSelectText(item.textId)}
                className={`cursor-pointer border-t border-neutral-100 transition-colors hover:bg-neutral-50 dark:border-neutral-900 dark:hover:bg-neutral-900/60 ${
                  selectedTextId === item.textId ? "bg-accent/5" : ""
                }`}
              >
                <td className="p-2 font-mono text-[10px] text-neutral-500">{item.textId}</td>
                <td className="p-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`h-2 w-2 shrink-0 rounded-sm ${CAUSE_BG_CLASS[item.causeCode]}`} />
                    <span className="whitespace-nowrap">{CAUSE_LABELS[item.causeCode]}</span>
                  </span>
                </td>
                <td className="p-2">
                  <LabelChip label={item.humanLabel} />
                </td>
                <td className="p-2">
                  <LabelChip label={item.predictedLabel} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && <div className="p-4 text-center text-xs text-neutral-400">조건에 맞는 글이 없습니다.</div>}
      </div>
    </div>
  );
}
