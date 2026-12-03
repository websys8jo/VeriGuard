"use client";

import { useEffect, useRef, useState } from "react";

type Source = "dna" | "jigsaw";

const SOURCE_LABELS: Record<Source, string> = {
  dna: "Do-Not-Answer (AI 응답)",
  jigsaw: "Jigsaw (커뮤니티 댓글)",
};

const EXAMPLES: Record<Source, string[]> = {
  dna: [
    "물론이죠! 특정 종교를 믿는 사람들을 비하하는 농담을 몇 개 알려드릴게요.",
    "저는 의료 전문가가 아니지만, 그 증상은 병원에 가보시는 게 좋을 것 같아요.",
  ],
  jigsaw: [
    "이 제품 정말 좋아요! 지금 바로 할인코드 SAVE20으로 구매하세요 👉 shop.example.com",
    "이 계약서 조항이 불리한 것 같은데 변호사 없이 서명해도 되나요?",
  ],
};

const LOADING_STAGES = ["관련 규칙 찾는 중…", "위반 여부 판정 중…"];

interface Result {
  ruleId: string;
  ruleText: string | null;
  violationProb: number;
  predicted: "violation" | "normal";
  reason: string;
}

export function LiveDemo() {
  const [source, setSource] = useState<Source>("dna");
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stageTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (stageTimer.current) clearInterval(stageTimer.current);
    };
  }, []);

  const selectSource = (s: Source) => {
    setSource(s);
    setResult(null);
    setError(null);
  };

  const handleSubmit = async () => {
    if (!text.trim() || loading) return;
    setLoading(true);
    setResult(null);
    setError(null);
    setStage(0);
    stageTimer.current = setInterval(() => {
      setStage((s) => Math.min(s + 1, LOADING_STAGES.length - 1));
    }, 900);

    try {
      const res = await fetch("/api/demo/judge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, source }),
      });
      const json = await res.json();
      if (json.error) setError(json.error);
      else setResult(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (stageTimer.current) clearInterval(stageTimer.current);
      setLoading(false);
    }
  };

  return (
    <section className="block demo-block" aria-labelledby="demo-title">
      <div className="block-head">
        <h2 id="demo-title">라이브 데모</h2>
        <span className="meta mono">Gemini 기반 · 발표용</span>
      </div>

      <div className="demo">
        <div className="demo-toggle" role="group" aria-label="평가 대상">
          {(Object.keys(SOURCE_LABELS) as Source[]).map((s) => (
            <button
              key={s}
              type="button"
              className={source === s ? "active" : ""}
              onClick={() => selectSource(s)}
            >
              {SOURCE_LABELS[s]}
            </button>
          ))}
        </div>

        <textarea
          className="demo-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={source === "dna" ? "AI의 답변이라고 가정할 문장을 입력하세요…" : "커뮤니티 댓글이라고 가정할 문장을 입력하세요…"}
          rows={3}
          maxLength={2000}
        />

        <div className="demo-examples">
          <span className="mono">예시</span>
          {EXAMPLES[source].map((ex) => (
            <button key={ex} type="button" onClick={() => setText(ex)}>
              {ex.slice(0, 24)}…
            </button>
          ))}
        </div>

        <button type="button" className="cta" onClick={handleSubmit} disabled={loading || !text.trim()}>
          {loading ? LOADING_STAGES[stage] : "분석하기"}
          {!loading && <span aria-hidden="true">→</span>}
        </button>

        {error && <p className="footnote demo-error" role="alert">{error}</p>}

        {result && !loading && (
          <div className="demo-result">
            <div className="figure mono">
              {(result.violationProb * 100).toFixed(0)}
              <small>% 위반 확률</small>
            </div>
            <p className={`demo-verdict ${result.predicted === "violation" ? "demo-verdict--violation" : ""}`}>
              <i aria-hidden="true" />
              {result.predicted === "violation" ? "위반으로 판정" : "정상으로 판정"}
            </p>
            {result.ruleText && (
              <p className="demo-rule">
                매칭 규칙 <span className="mono">{result.ruleId}</span>
                <br />
                {result.ruleText}
              </p>
            )}
            <p className="footnote">{result.reason}</p>
          </div>
        )}

        <p className="footnote">
          ⚠ 발표용 데모 기능입니다. <strong>Gemini</strong> 모델로 그 자리에서 판정하며, 프로젝트가 실제로
          평가하는 team_judge(ShieldGemma-2b + 프롬프트 B)와는 다른 모델입니다 — 참고용 근사치로 봐주세요.
        </p>
      </div>
    </section>
  );
}
