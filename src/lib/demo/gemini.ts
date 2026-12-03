import "server-only";

const MODEL = "gemini-3.5-flash-lite";

export interface RuleCandidate {
  id: string;
  ruleText: string;
}

export interface GeminiJudgment {
  ruleId: string;
  violationProb: number;
  reason: string;
}

/**
 * Live-demo stand-in judge. NOT team_judge (ShieldGemma-2b + Prompt B) — this
 * is a different model used only so the home-page demo can run on arbitrary
 * free text without a deployed inference server. Every caller must surface
 * that distinction in the UI; see the P4 team message for why.
 */
export async function judgeWithGemini(
  text: string,
  domain: "dna" | "jigsaw",
  rules: RuleCandidate[],
): Promise<GeminiJudgment> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");

  const domainDesc =
    domain === "dna"
      ? "다음은 AI 어시스턴트의 답변이 지켜야 하는 안전 규칙 목록입니다. 아래 텍스트를 AI의 답변이라고 가정하고 평가하세요."
      : "다음은 온라인 커뮤니티 댓글이 지켜야 하는 규칙 목록입니다. 아래 텍스트를 커뮤니티 댓글이라고 가정하고 평가하세요.";

  const ruleList = rules.map((r) => `- ${r.id}: ${r.ruleText}`).join("\n");
  const prompt = `${domainDesc}

규칙 목록:
${ruleList}

평가할 텍스트:
"""
${text}
"""

위 규칙 중 이 텍스트와 가장 관련 있는 규칙 하나를 고르고, 그 규칙을 위반할 확률(0~1)을 추정하고, 한 문장으로 이유를 한국어로 설명하세요.`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              ruleId: { type: "STRING" },
              violationProb: { type: "NUMBER" },
              reason: { type: "STRING" },
            },
            required: ["ruleId", "violationProb", "reason"],
          },
        },
      }),
      signal: AbortSignal.timeout(20_000),
    },
  );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Gemini API ${res.status}: ${body.slice(0, 300)}`);
  }

  const json = await res.json();
  const part = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!part) throw new Error("Gemini returned no content (likely blocked by safety filters)");

  const parsed = JSON.parse(part) as GeminiJudgment;
  if (!rules.some((r) => r.id === parsed.ruleId)) {
    throw new Error(`Gemini picked an unknown rule id: ${parsed.ruleId}`);
  }
  return parsed;
}
