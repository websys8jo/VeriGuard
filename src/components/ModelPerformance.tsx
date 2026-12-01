import { BASELINE_MODELS, cohensKappa, fetchModelJudgments, fetchTexts } from "@/lib/p2/judgments";
import { MODEL_SHORT_LABELS } from "@/lib/p2/models";
import { kappaLabel } from "@/lib/p2/statusTier";

const pct = (v: number) => `${(v * 100).toFixed(1)}`;

function Shell({ meta, children }: { meta: string; children: React.ReactNode }) {
  return (
    <section className="block" aria-labelledby="perf-title">
      <div className="block-head">
        <h2 id="perf-title">모델 성능</h2>
        <span className="meta mono">{meta}</span>
      </div>
      {children}
    </section>
  );
}

/**
 * Per-model agreement with human labels, same rule as P2: violation_prob >= 0.5
 * counts as "violation", only texts with a human label are scored.
 */
export async function ModelPerformance() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return (
      <Shell meta="사람 라벨 기준">
        <p className="notice">데이터가 연결되면 모델별 정확도·F1·κ가 표시됩니다.</p>
      </Shell>
    );
  }

  let rows;
  try {
    const texts = (await fetchTexts({})).filter((t) => t.humanLabel);
    const labelById = new Map(texts.map((t) => [t.id, t.humanLabel === "violation"]));
    const ids = new Set(labelById.keys());

    rows = await Promise.all(
      BASELINE_MODELS.map(async (model) => {
        const probs = await fetchModelJudgments(model, ids);
        const pred: boolean[] = [];
        const gold: boolean[] = [];
        for (const [id, p] of probs) {
          pred.push(p >= 0.5);
          gold.push(labelById.get(id)!);
        }
        let tp = 0, fp = 0, fn = 0, correct = 0;
        pred.forEach((p, i) => {
          if (p === gold[i]) correct++;
          if (p && gold[i]) tp++;
          else if (p && !gold[i]) fp++;
          else if (!p && gold[i]) fn++;
        });
        const n = pred.length;
        return {
          model,
          n,
          accuracy: n ? correct / n : null,
          f1: tp ? (2 * tp) / (2 * tp + fp + fn) : n ? 0 : null,
          kappa: n ? cohensKappa(pred, gold).kappa : null,
        };
      }),
    );
  } catch {
    return (
      <Shell meta="사람 라벨 기준">
        <p className="notice" role="status">성능 데이터를 불러오지 못했습니다.</p>
      </Shell>
    );
  }

  const best = Math.max(...rows.map((r) => r.accuracy ?? -1));

  return (
    <Shell meta="사람 라벨 기준 · 확률 ≥ 0.5 = 위반">
      <div className="perf" role="table" aria-label="모델별 성능">
        <div className="perf-row perf-head" role="row">
          <span role="columnheader">모델</span>
          <span role="columnheader">정확도</span>
          <span role="columnheader" className="num">F1</span>
          <span role="columnheader" className="num">κ</span>
          <span role="columnheader" className="num">n</span>
        </div>
        {rows.map((r) => {
          const top = r.accuracy != null && r.accuracy === best;
          return (
            <div key={r.model} className={top ? "perf-row top" : "perf-row"} role="row">
              <span role="cell" className="perf-model">{MODEL_SHORT_LABELS[r.model]}</span>
              <span role="cell" className="perf-acc">
                <span className="perf-value mono">{r.accuracy == null ? "—" : pct(r.accuracy)}<small>%</small></span>
                <span className="bar"><span style={{ width: `${(r.accuracy ?? 0) * 100}%` }} /></span>
              </span>
              <span role="cell" className="num mono">{r.f1 == null ? "—" : r.f1.toFixed(3)}</span>
              <span role="cell" className="num">
                <span className="mono">{r.kappa == null ? "—" : r.kappa.toFixed(3)}</span>
                {r.kappa != null && <small className="perf-band">{kappaLabel(r.kappa)}</small>}
              </span>
              <span role="cell" className="num mono muted">{r.n.toLocaleString("ko-KR")}</span>
            </div>
          );
        })}
      </div>
    </Shell>
  );
}
