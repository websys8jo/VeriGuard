import Link from "next/link";
import { Suspense } from "react";
import { DbStatus } from "@/components/DbStatus";
import { DashboardInsights } from "@/components/DashboardInsights";
import { ModelPerformance } from "@/components/ModelPerformance";
import { LiveDemo } from "@/components/LiveDemo";
import { PipelineFlow } from "@/components/PipelineFlow";
import { P4Results } from "@/components/P4Results";
import { IntroBackground } from "@/components/IntroBackground";

export default function Home() {
  return (
    <div className="home">
      <section className="intro">
        <IntroBackground />
        <div className="intro-content">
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
        </div>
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

      <P4Results />

      <Suspense
        fallback={
          <section className="block">
            <p className="notice" role="status">분석 단계를 불러오는 중…</p>
          </section>
        }
      >
        <PipelineFlow />
      </Suspense>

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
