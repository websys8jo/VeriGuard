import { createClient } from "@/lib/supabase/server";

const TABLES = ["texts", "rules", "judgments", "diagnoses", "rule_revisions"] as const;
const LABELS: Record<(typeof TABLES)[number], string> = {
  texts: "텍스트",
  rules: "규칙",
  judgments: "판정",
  diagnoses: "진단",
  rule_revisions: "수정안",
};

export async function DbStatus() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return (
      <section className="block" aria-label="데이터 현황">
        <div className="block-head">
          <h2>데이터</h2>
          <span className="meta mono status warn"><i />미연결</span>
        </div>
        <p className="notice">Supabase 환경 변수가 설정되면 데이터 현황이 표시됩니다.</p>
      </section>
    );
  }

  const supabase = await createClient();
  const counts = await Promise.all(
    TABLES.map(async (table) => {
      const { count, error } = await supabase.from(table).select("*", { count: "exact", head: true });
      return { table, count, error: error?.message ?? null };
    }),
  );
  const anyError = counts.some((c) => c.error);

  return (
    <section className="block" aria-label="데이터 현황">
      <div className="block-head">
        <h2>데이터</h2>
        <span className={anyError ? "meta mono status warn" : "meta mono status"}>
          <i />
          {anyError ? "일부 조회 실패" : "Supabase 연결됨"}
        </span>
      </div>
      <dl className="stats">
        {counts.map((c) => (
          <div key={c.table}>
            <dt>{LABELS[c.table]}</dt>
            <dd className="mono">
              {c.error ? (
                <span className="err" title={c.error}>조회 실패</span>
              ) : c.count == null ? (
                "—"
              ) : (
                c.count.toLocaleString("ko-KR")
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
