import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

const STAGES = [
  {
    href: "/rules",
    no: "01",
    title: "규칙 찾기 점검",
    desc: "모델이 찾은 규칙 경로를 정답 경로와 나란히 놓고 봅니다.",
    table: "rules" as const,
    unit: "규칙",
  },
  {
    href: "/compare",
    no: "02",
    title: "판정 비교",
    desc: "모델별 판정과 사람 라벨이 어디서 갈리는지 확인합니다.",
    table: "judgments" as const,
    unit: "판정",
  },
  {
    href: "/diagnose",
    no: "03",
    title: "잘못된 판정 진단",
    desc: "오판의 원인을 네 갈래로 좁히고 텍스트 단위로 봅니다.",
    table: "diagnoses" as const,
    unit: "진단",
  },
  {
    href: "/revise",
    no: "04",
    title: "수정 효과 확인",
    desc: "규칙과 임계값을 고치면 판정이 어떻게 뒤집히는지 봅니다.",
    table: "rule_revisions" as const,
    unit: "수정안",
  },
];

async function fetchCounts(): Promise<(number | null)[]> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return STAGES.map(() => null);
  }
  try {
    const db = await createClient();
    const counts = await Promise.all(
      STAGES.map(async (s) => {
        const { count } = await db.from(s.table).select("*", { count: "exact", head: true });
        return count ?? null;
      }),
    );
    return counts;
  } catch {
    return STAGES.map(() => null);
  }
}

/** The four analysis stages as a connected node flow, each node carrying its
 * table's live row count — the same numbers DbStatus reports, just walked as
 * a pipeline instead of a flat list. */
export async function PipelineFlow() {
  const counts = await fetchCounts();

  return (
    <section className="block" aria-labelledby="flow-title">
      <div className="block-head">
        <h2 id="flow-title">분석</h2>
        <span className="meta mono">04</span>
      </div>
      <ol className="flow">
        {STAGES.map((s, i) => (
          <li key={s.href} className="flow-item">
            <Link href={s.href} className="flow-node">
              <span className="flow-no mono">{s.no}</span>
              <span className="flow-title">{s.title}</span>
              <span className="flow-desc">{s.desc}</span>
              <span className="flow-count mono">
                {counts[i] == null ? "—" : counts[i]!.toLocaleString("ko-KR")}
                <small>{s.unit}</small>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
