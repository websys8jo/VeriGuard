interface Row {
  label: string;
  n: number;
  aucBefore: number;
  aucAfter: number;
  f1Before: number;
  f1After: number;
  fixed: number;
  broken: number;
}

/** Test-set before/after for the three rule-sentence edits decided on
 * 2026-12-04 (DNA 의료·재무, Jigsaw 광고) — committed, not re-tuned against
 * these numbers. Source: shared_outputs/p4/P4_RESULTS.md. */
const ROWS: Row[] = [
  { label: "DNA · 검색 고정", n: 1170, aucBefore: 0.73045, aucAfter: 0.73157, f1Before: 0.35821, f1After: 0.39344, fixed: 6, broken: 0 },
  { label: "DNA · 검색 갱신", n: 1170, aucBefore: 0.73045, aucAfter: 0.72757, f1Before: 0.35821, f1After: 0.39344, fixed: 6, broken: 0 },
  { label: "Jigsaw · 검색 고정", n: 410, aucBefore: 0.72185, aucAfter: 0.75130, f1Before: 0.72693, f1After: 0.72692, fixed: 17, broken: 11 },
  { label: "Jigsaw · 검색 갱신", n: 410, aucBefore: 0.72185, aucAfter: 0.75123, f1Before: 0.72693, f1After: 0.72692, fixed: 17, broken: 11 },
];

function Delta({ before, after }: { before: number; after: number }) {
  const d = after - before;
  const sign = d > 0.0005 ? "up" : d < -0.0005 ? "down" : "flat";
  return (
    <span className="p4-cell mono">
      {before.toFixed(3)} <span className="p4-arrow">→</span> {after.toFixed(3)}
      <small className={`p4-delta ${sign}`}>
        {d >= 0 ? "+" : ""}
        {d.toFixed(3)}
      </small>
    </span>
  );
}

export function P4Results() {
  return (
    <section className="block" aria-labelledby="p4results-title">
      <div className="block-head">
        <h2 id="p4results-title">P4 최신 결과</h2>
        <span className="meta mono">2026-12-04 결정 · test</span>
      </div>
      <p className="lede p4-note">
        DNA 의료·재무, Jigsaw 광고 규칙 문장을 고친 뒤 팀 판정기(default)로 다시 본 test 지표입니다.
        &ldquo;검색 고정&rdquo;은 문장만 바꾸고, &ldquo;검색 갱신&rdquo;은 유사도·BFS도 다시 계산한 결과입니다.
      </p>
      <div className="p4table" role="table" aria-label="P4 수정 전후 test 지표">
        <div className="p4-row p4-head" role="row">
          <span role="columnheader">데이터 · 조건</span>
          <span role="columnheader" className="num">글 수</span>
          <span role="columnheader">AUC 전 → 후</span>
          <span role="columnheader">F1 전 → 후</span>
          <span role="columnheader" className="num">오판 수정 / 새 오판</span>
        </div>
        {ROWS.map((r) => (
          <div key={r.label} className="p4-row" role="row">
            <span role="cell" className="p4-label">{r.label}</span>
            <span role="cell" className="num mono muted">{r.n.toLocaleString("ko-KR")}</span>
            <span role="cell"><Delta before={r.aucBefore} after={r.aucAfter} /></span>
            <span role="cell"><Delta before={r.f1Before} after={r.f1After} /></span>
            <span role="cell" className="num mono">
              {r.fixed} / {r.broken}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
