import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CAUSE_CODES, CAUSE_LABELS } from "@/lib/p3/causes";

const MODELS = [
  { id: "llama_guard_3_1b", name: "Llama Guard 3", detail: "1B" },
  { id: "qwen3guard_gen_0_6b", name: "Qwen3Guard", detail: "0.6B" },
  { id: "shieldgemma_2b", name: "ShieldGemma", detail: "2B" },
  { id: "team_judge", name: "Team Judge", detail: "팀 모델" },
];
const format = (n: number) => n.toLocaleString("ko-KR");

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section className="block" aria-labelledby="insights-title">
      <div className="block-head">
        <h2 id="insights-title">현황</h2>
        <span className="meta mono">전체 조건 합산</span>
      </div>
      <div className="insights">{children}</div>
    </section>
  );
}

function Head({ title, href, cta }: { title: string; href: string; cta: string }) {
  return (
    <div className="insight-head">
      <h3>{title}</h3>
      <Link href={href} className="mono">{cta} →</Link>
    </div>
  );
}

export async function DashboardInsights() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return (
      <Shell>
        <article className="insight">
          <Head title="모델별 판정" href="/compare" cta="비교" />
          <p className="footnote">데이터가 연결되면 모델별 판정 건수가 표시됩니다.</p>
        </article>
        <article className="insight">
          <Head title="오판 원인 분포" href="/diagnose" cta="진단" />
          <p className="footnote">데이터가 연결되면 원인별 비율이 표시됩니다.</p>
        </article>
      </Shell>
    );
  }

  const db = await createClient();
  const [models, causes] = await Promise.all([
    Promise.all(
      MODELS.map(async (model) => {
        const { count, error } = await db
          .from("judgments")
          .select("*", { count: "exact", head: true })
          .eq("model_name", model.id);
        return { ...model, count: count ?? 0, failed: !!error };
      }),
    ),
    Promise.all(
      CAUSE_CODES.map(async (code) => {
        const { count, error } = await db
          .from("diagnoses")
          .select("*", { count: "exact", head: true })
          .eq("cause_code", code);
        return { code, label: CAUSE_LABELS[code], count: count ?? 0, failed: !!error };
      }),
    ),
  ]);

  const modelError = models.some((m) => m.failed);
  const causeError = causes.some((c) => c.failed);
  const modelTotal = models.reduce((sum, m) => sum + m.count, 0);
  const causeTotal = causes.reduce((sum, c) => sum + c.count, 0);
  const maxModel = Math.max(...models.map((m) => m.count), 1);
  const leading = causes.reduce((top, c) => (c.count > top.count ? c : top), causes[0]);

  return (
    <Shell>
      <article className="insight">
        <Head title="모델별 판정" href="/compare" cta="비교" />
        {modelError ? (
          <p className="footnote" role="status">판정 데이터를 불러오지 못했습니다.</p>
        ) : (
          <>
            <div className="figure mono">
              {format(modelTotal)}
              <small>건</small>
            </div>
            <div className="bars">
              {models.map((m) => (
                <div key={m.id}>
                  <div className="bar-label">
                    <span>
                      {m.name}
                      <small>{m.detail}</small>
                    </span>
                    <span className="mono">{format(m.count)}</span>
                  </div>
                  <div className="bar">
                    <span style={{ width: `${(m.count / maxModel) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <p className="footnote">같은 텍스트라도 모델·조건별 판정은 각각 집계됩니다.</p>
          </>
        )}
      </article>

      <article className="insight">
        <Head title="오판 원인 분포" href="/diagnose" cta="진단" />
        {causeError ? (
          <p className="footnote" role="status">진단 데이터를 불러오지 못했습니다.</p>
        ) : !causeTotal ? (
          <p className="footnote">아직 저장된 진단이 없습니다.</p>
        ) : (
          <>
            <div className="figure mono">
              {format(causeTotal)}
              <small>건 진단</small>
            </div>
            <div className="stack" aria-hidden="true">
              {causes.map((c) => (
                <span
                  key={c.code}
                  style={{ flex: c.count, background: `var(--cause-${c.code})` }}
                />
              ))}
            </div>
            <ul className="legend">
              {causes.map((c) => (
                <li key={c.code}>
                  <i style={{ background: `var(--cause-${c.code})` }} />
                  <span>{c.label}</span>
                  <span className="mono">{((c.count / causeTotal) * 100).toFixed(1)}%</span>
                  <span className="count mono">{format(c.count)}</span>
                </li>
              ))}
            </ul>
            <p className="footnote">
              가장 많은 원인은 <strong>{leading.label}</strong>입니다.
            </p>
          </>
        )}
      </article>
    </Shell>
  );
}
