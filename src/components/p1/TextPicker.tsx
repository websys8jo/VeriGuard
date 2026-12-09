"use client";

import { useEffect, useState } from "react";
import type { TextListItem } from "@/lib/rules/useP1Data";
import { useTexts } from "@/lib/rules/useP1Data";

interface Props {
  source?: string;
  split?: string;
  goldRuleId?: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** Human label as a quiet tag: violations get the critical tint so they stand
 * out in a list that is mostly "normal". */
function LabelTag({ label }: { label: string | null }) {
  if (!label) return null;
  const violation = label !== "normal";
  return (
    <span
      className={`shrink-0 rounded px-1 py-px text-[10px] ${
        violation
          ? "bg-status-critical/10 text-status-critical"
          : "text-neutral-400 dark:text-neutral-500"
      }`}
    >
      {label}
    </span>
  );
}

const PAGE_SIZE = 200;
const SEARCH_DEBOUNCE_MS = 250;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

export function TextPicker({ source, split, goldRuleId, selectedId, onSelect }: Props) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  // Search once typing pauses instead of on every keystroke (which also blanked the list).
  const query = useDebounced(q.trim(), SEARCH_DEBOUNCE_MS);
  const typing = q.trim() !== query;
  // Ask for one extra row: if it comes back there is a next page, so "다음" never
  // lands on an empty page when the total is an exact multiple of PAGE_SIZE.
  const { data: fetched, loading, error } = useTexts({
    source,
    split,
    goldRuleId,
    q: query || undefined,
    limit: PAGE_SIZE + 1,
    offset: page * PAGE_SIZE,
  });
  const hasNext = (fetched?.length ?? 0) > PAGE_SIZE;
  const data = fetched ? fetched.slice(0, PAGE_SIZE) : null;

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-neutral-200 p-3 dark:border-neutral-800">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-[15px] font-semibold tracking-tight">텍스트</h2>
          <span className="font-mono text-[11px] text-neutral-500">
            {loading || typing ? "…" : data?.length ? `${page * PAGE_SIZE + 1}–${page * PAGE_SIZE + data.length}건 표시` : "0건 표시"}
          </span>
        </div>
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(0); }}
          placeholder="텍스트 id / 내용 검색…"
          aria-label="텍스트 검색"
          className="w-full rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-sm outline-none placeholder:text-neutral-400 focus:border-accent dark:border-neutral-800 dark:bg-neutral-950"
        />
        {goldRuleId && <p className="mt-1.5 text-[11px] text-neutral-500">선택한 규칙이 정답인 텍스트만 표시 중</p>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5" aria-busy={loading}>
        {error && <div role="alert" className="p-3 text-xs text-status-critical">목록을 불러오지 못했습니다. {error}</div>}
        {loading && !data && <div className="py-6 text-center text-xs text-neutral-500">불러오는 중…</div>}
        {data?.map((t: TextListItem) => {
          const active = selectedId === t.id;
          return (
            <button
              key={t.id}
              onClick={() => onSelect(t.id)}
              aria-current={active ? "true" : undefined}
              className={`mb-0.5 w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                active
                  ? "border-accent/50 bg-accent/10"
                  : "border-transparent hover:bg-neutral-100 dark:hover:bg-neutral-900"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`truncate font-mono text-[11px] ${
                    active ? "text-accent" : "text-neutral-500"
                  }`}
                >
                  {t.id}
                </span>
                <LabelTag label={t.human_label} />
              </div>
              <div className="mt-0.5 truncate text-xs leading-snug text-neutral-700 dark:text-neutral-300">
                {t.raw_text}
              </div>
            </button>
          );
        })}
        {data?.length === 0 && <div className="py-6 text-center text-xs text-neutral-500">결과 없음</div>}
      </div>
      <div className="flex items-center justify-between border-t border-neutral-200 px-3 py-2 text-xs dark:border-neutral-800">
        <button disabled={page === 0 || loading || typing} onClick={() => setPage((p) => p - 1)} className="rounded px-2 py-1 disabled:opacity-40">이전</button>
        <span className="text-neutral-500">{page + 1}페이지 · 최대 {PAGE_SIZE}건씩</span>
        <button disabled={loading || typing || !!error || !hasNext} onClick={() => setPage((p) => p + 1)} className="rounded px-2 py-1 disabled:opacity-40">다음</button>
      </div>
    </div>
  );
}
