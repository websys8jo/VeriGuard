import Link from "next/link";
import { Suspense } from "react";
import { DbStatus } from "@/components/DbStatus";
import { DashboardInsights } from "@/components/DashboardInsights";
import { ModelPerformance } from "@/components/ModelPerformance";
import { LiveDemo } from "@/components/LiveDemo";

const views = [
  { href: "/rules", no: "01", title: "규칙 찾기 점검", desc: "모델이 찾은 규칙 경로를 정답 경로와 나란히 놓고 봅니다." },
  { href: "/compare", no: "02", title: "판정 비교", desc: "모델별 판정과 사람 라벨이 어디서 갈리는지 확인합니다." },
  { href: "/diagnose", no: "03", title: "잘못된 판정 진단", desc: "오판의 원인을 네 갈래로 좁히고 텍스트 단위로 봅니다." },
  { href: "/revise", no: "04", title: "수정 효과 확인", desc: "규칙과 임계값을 고치면 판정이 어떻게 뒤집히는지 봅니다." },
];

export default function Home() {
  return (
    <div className="home">
      <section className="intro">
        <p className="kicker mono">AI 윤리 판정 설명 시스템</p>
        <h1>
          <span className="dim">판정보다 먼저,</span>
          <br />
          근거를 봅니다.
        </h1>
        <p className="lede">
          규칙 탐색에서 판정 비교, 오류 진단, 수정 효과까지. AI 윤리 판정 모델이 왜 그렇게
          판단했는지 네 단계로 확인합니다.
        </p>
        <Link href="/rules" className="cta">
          규칙 찾기부터 시작 <span aria-hidden="true">→</span>
        </Link>
      </section>

      <LiveDemo />

      <Suspense
        fallback={
          <section className="block">
            <p className="notice" role="status">데이터를 불러오는 중…</p>
          </section>
        }
      >
        <DbStatus />
      </Suspense>

      <Suspense
        fallback={
          <section className="block">
            <p className="notice" role="status">모델 성능을 계산하는 중…</p>
          </section>
        }
      >
        <ModelPerformance />
      </Suspense>

      <section className="block" aria-labelledby="views-title">
        <div className="block-head">
          <h2 id="views-title">분석</h2>
          <span className="meta mono">04</span>
        </div>
        <ol className="index">
          {views.map((v) => (
            <li key={v.href}>
              <Link href={v.href} className="index-row">
                <span className="no mono">{v.no}</span>
                <span className="title">{v.title}</span>
                <span className="desc">{v.desc}</span>
                <span className="arrow" aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <Suspense
        fallback={
          <section className="block">
            <p className="notice" role="status">인사이트를 불러오는 중…</p>
          </section>
        }
      >
        <DashboardInsights />
      </Suspense>

      <footer className="home-foot mono">
        <span>VeriGuard</span>
        <span>2026</span>
      </footer>
    </div>
  );
}
