"use client";

import { useMemo, useRef, useState } from "react";
import { useAppStore } from "@/lib/store/useAppStore";
import { useCoords, useDiagnoses, type CoordPoint } from "@/lib/p3/useP3Data";
import { useRules } from "@/lib/rules/useP1Data";
import { ancestorsOf } from "@/lib/rules/tree";
import { CAUSE_BG_CLASS, CAUSE_CODES, CAUSE_LABELS, type CauseCode, type K } from "@/lib/p3/causes";
import { CauseDistribution } from "./CauseDistribution";
import { DiagnosisList } from "./DiagnosisList";
import { DiagnosisDetail } from "./DiagnosisDetail";
import { CauseMap, pointsInRegion, type MapRegion } from "./CauseMap";

function pct(part: number, whole: number) {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "–";
}

function countByCause(points: CoordPoint[]): Record<CauseCode, number> {
  const out: Record<CauseCode, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const p of points) out[p.causeCode] += 1;
  return out;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-[11px] font-medium tracking-wide text-neutral-500 dark:text-neutral-400">{children}</div>;
}

function SelectionSummary({
  selected,
  total,
  ruleTextById,
  onClear,
}: {
  selected: CoordPoint[] | null;
  total: number;
  ruleTextById: Map<string, string>;
  onClear: () => void;
}) {
  if (selected === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <svg width="44" height="34" viewBox="0 0 44 34" aria-hidden className="text-neutral-300 dark:text-neutral-700">
          <rect x="1" y="1" width="42" height="32" rx="4" fill="none" stroke="currentColor" strokeDasharray="4 3" />
          <circle cx="13" cy="12" r="2.5" className="fill-cause-1" />
          <circle cx="22" cy="20" r="2.5" className="fill-cause-2" />
          <circle cx="30" cy="11" r="2.5" className="fill-cause-3" />
        </svg>
        <p className="max-w-[260px] break-keep text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
          지도에서 영역을 드래그하면 오판 원인과 빈출 규칙을 볼 수 있습니다.
        </p>
      </div>
    );
  }

  const n = selected.length;
  const causeCounts = countByCause(selected);
  const ruleCounts = new Map<string, number>();
  for (const p of selected) ruleCounts.set(p.goldRuleId, (ruleCounts.get(p.goldRuleId) ?? 0) + 1);
  const topRules = [...ruleCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topMax = topRules[0]?.[1] ?? 1;
  const nonzero = CAUSE_CODES.filter((c) => causeCounts[c] > 0);

  return (
    <div className="flex h-full min-h-0 flex-col gap-6">
      {/* 1. 선택 건수 */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <SectionLabel>선택 영역</SectionLabel>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="font-mono text-[40px] font-medium leading-none tracking-tight tabular-nums">{n}</span>
            <span className="text-sm text-neutral-500">건</span>
          </div>
          <div className="mt-1.5 text-xs text-neutral-500 tabular-nums">
            지도 전체 {total}건 중 {pct(n, total)}
          </div>
        </div>
        <button
          onClick={onClear}
          className="shrink-0 rounded-full border border-neutral-200 px-3 py-1 text-xs text-neutral-600 transition-colors hover:border-neutral-400 hover:text-neutral-900 dark:border-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-100"
        >
          선택 해제
        </button>
      </div>

      {n === 0 ? (
        <p className="text-sm text-neutral-500">이 영역에는 점이 없습니다. 점이 모인 곳을 다시 드래그해 보세요.</p>
      ) : (
        <>
          {/* 2. 원인 분포 */}
          <div>
            <SectionLabel>원인 분포</SectionLabel>
            <div className="mt-2.5 flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label="선택 영역 원인 분포">
              {nonzero.map((c) => (
                <div key={c} style={{ flexGrow: causeCounts[c], flexBasis: 0 }} className={`${CAUSE_BG_CLASS[c]} min-w-[3px]`} />
              ))}
            </div>
            <ul className="mt-3 space-y-1.5">
              {CAUSE_CODES.map((c) => (
                <li
                  key={c}
                  className={`grid grid-cols-[10px_1fr_auto_52px] items-center gap-2.5 text-[13px] ${
                    causeCounts[c] === 0 ? "text-neutral-400 dark:text-neutral-600" : ""
                  }`}
                >
                  <span className={`h-2.5 w-2.5 rounded-sm ${CAUSE_BG_CLASS[c]} ${causeCounts[c] === 0 ? "opacity-30" : ""}`} />
                  <span>{CAUSE_LABELS[c]}</span>
                  <span className="text-right font-mono tabular-nums">{causeCounts[c]}</span>
                  <span className="text-right font-mono text-xs text-neutral-500 tabular-nums">{pct(causeCounts[c], n)}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* 3. 빈출 규칙 */}
          <div className="min-h-0 flex-1">
            <SectionLabel>빈출 정답 규칙 상위 {topRules.length}</SectionLabel>
            <ol className="mt-2.5 space-y-2.5">
              {topRules.map(([ruleId, count], i) => (
                <li key={ruleId} className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-x-2.5 text-[13px]">
                  <span className="font-mono text-xs leading-[18px] text-neutral-400 tabular-nums">{i + 1}</span>
                  <div className="min-w-0">
                    <p className="line-clamp-2 leading-snug text-neutral-800 dark:text-neutral-200" title={ruleTextById.get(ruleId) ?? ruleId}>
                      {ruleTextById.get(ruleId) ?? ruleId}
                    </p>
                    <div className="mt-1.5 h-[3px] w-full rounded-full bg-neutral-100 dark:bg-neutral-800">
                      <div className="h-full rounded-full bg-neutral-700 dark:bg-neutral-300" style={{ width: `${(count / topMax) * 100}%` }} />
                    </div>
                  </div>
                  <span className="font-mono leading-[18px] tabular-nums">{count}</span>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </div>
  );
}

export function DiagnoseView() {
  const { filters, selectedTextId, setSelectedTextId } = useAppStore();
  const [k, setK] = useState<K>(5);
  const [cause, setCause] = useState<CauseCode | null>(null);
  // The region belongs to the source it was drawn on; switching source drops it.
  const [regionState, setRegionState] = useState<{ source: string; region: MapRegion } | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  // diagnoses only cover dev (P3 scope per shared_outputs/p3/README.md)
  const { data: summaryData } = useDiagnoses({ source: filters.source, k, cause: null });
  const { data: coordsData, loading: coordsLoading, error: coordsError } = useCoords({ source: filters.source, k });
  const { data: rules } = useRules();
  const ruleTextById = useMemo(() => new Map((rules ?? []).map((r) => [r.id, r.ruleText])), [rules]);

  const allowedRuleIds = useMemo(() => filters.ruleId
    ? new Set((rules ?? []).filter((r) => ancestorsOf(rules ?? [], r.id).some((n) => n.id === filters.ruleId)).map((r) => r.id))
    : null, [rules, filters.ruleId]);
  const points = useMemo(() => (coordsData?.points ?? []).filter((p) =>
    (!allowedRuleIds || allowedRuleIds.has(p.goldRuleId)) && (cause === null || p.causeCode === cause)), [coordsData, allowedRuleIds, cause]);
  const scopeKey = `${filters.source}-${filters.ruleId ?? "all"}-${cause ?? "all"}`;
  const region = regionState?.source === scopeKey ? regionState.region : null;
  const summary = useMemo(() => {
    if (!summaryData) return null;
    const counts = { dna: { 1: 0, 2: 0, 3: 0, 4: 0 }, jigsaw: { 1: 0, 2: 0, 3: 0, 4: 0 } };
    for (const item of summaryData.items) {
      if (!allowedRuleIds || allowedRuleIds.has(item.goldRuleId)) counts[item.source][item.causeCode]++;
    }
    return counts;
  }, [summaryData, allowedRuleIds]);
  const activeTextId = selectedTextId && points.some((p) => p.textId === selectedTextId) ? selectedTextId : null;
  const selected = useMemo(() => (region ? pointsInRegion(points, region) : null), [points, region]);
  const mapCounts = useMemo(() => countByCause(points), [points]);

  if (filters.source === "prosocial") {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm text-neutral-500">
        <p className="max-w-md">
          ProsocialDialog는 규칙 기반 정답(gold_rule_id)이 없어 오판 진단(P3) 대상이 아닙니다. 필터에서
          출처를 바꿔주세요.
        </p>
      </div>
    );
  }

  const openFromMap = (id: string) => {
    setSelectedTextId(id);
    detailRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="space-y-4 p-4">
        <section className="p3-stage">
          {/* 지도: 제목 · 조작 안내 · 범례를 한 묶음으로 */}
          <div className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-4 dark:border-neutral-800 dark:bg-neutral-900/40">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight">오판 지도</h2>
                <p className="mt-0.5 text-xs text-neutral-500">
                  드래그로 영역 선택 · 점을 클릭하면 사례 상세
                  <span className="mx-1.5 text-neutral-300 dark:text-neutral-700">|</span>
                  dev · 임베딩 2D 좌표, 가로·세로 같은 축척
                </p>
              </div>
              <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-700 dark:text-neutral-300" aria-label="원인 범례">
                {CAUSE_CODES.map((c) => (
                  <li key={c} className="flex items-center gap-1.5">
                    <span className={`h-2.5 w-2.5 rounded-full ${CAUSE_BG_CLASS[c]}`} />
                    {CAUSE_LABELS[c]}
                    <span className="font-mono text-neutral-400 tabular-nums">{mapCounts[c]}</span>
                  </li>
                ))}
              </ul>
            </div>
            {coordsError ? (
              <div className="flex aspect-[4/3] w-full items-center justify-center rounded-lg border border-neutral-200 text-sm text-red-600 dark:border-neutral-800">
                지도 좌표를 불러오지 못했습니다: {coordsError}
              </div>
            ) : (
              <CauseMap
                points={points}
                loading={coordsLoading}
                region={region}
                selectedTextId={activeTextId}
                onSelectText={openFromMap}
                onRegionChange={(r) => setRegionState(r ? { source: scopeKey, region: r } : null)}
              />
            )}
          </div>

          {/* 요약: 선택 건수 → 원인 분포 → 빈출 규칙 */}
          <aside className="min-h-[320px] overflow-y-auto rounded-xl border border-neutral-200 p-5 dark:border-neutral-800">
            <SelectionSummary
              selected={selected}
              total={points.length}
              ruleTextById={ruleTextById}
              onClear={() => setRegionState(null)}
            />
          </aside>
        </section>

        <section className="grid gap-4 lg:h-[max(520px,calc(100vh-150px))] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_360px]">
          <div className="min-h-0 overflow-y-auto">
            <CauseDistribution
              summary={summary}
              k={k}
              onKChange={setK}
              selectedCause={cause}
              onSelectCause={setCause}
            />
          </div>

          <div className="h-[420px] min-h-0 overflow-hidden lg:h-auto">
            <DiagnosisList
              source={filters.source}
              k={k}
              cause={cause}
              ruleId={filters.ruleId}
              selectedTextId={activeTextId}
              onSelectText={setSelectedTextId}
            />
          </div>

          <div
            ref={detailRef}
            className="flex min-h-[240px] scroll-mt-4 flex-col overflow-y-auto rounded-xl border border-neutral-200 lg:min-h-0 dark:border-neutral-800"
          >
            {activeTextId ? (
              <DiagnosisDetail key={activeTextId} textId={activeTextId} k={k} />
            ) : (
              <div className="flex flex-1 items-center justify-center p-4 text-center text-sm text-neutral-500">
                목록이나 지도에서 글을 선택하세요.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
