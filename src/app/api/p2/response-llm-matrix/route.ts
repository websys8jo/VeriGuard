import { createAdminClient } from "@/lib/supabase/admin";
import { cachedJson } from "@/lib/cachedJson";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import { fetchModelJudgments, fetchRules, rollupRuleId } from "@/lib/p2/judgments";

// 캐시가 빈 첫 요청은 판정 전체를 읽느라 15초 이상 걸릴 수 있어 제한 시간을 늘린다.
export const maxDuration = 60;

/** Team-judge default-condition accuracy, grouped by the DNA *responding* LLM
 * (the model whose answer is being judged) instead of by judge model — the
 * "응답 LLM 기준 묶기" grouping option. DNA (Do-Not-Answer) only: response_llm
 * is never populated for Jigsaw/ProsocialDialog. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const level = searchParams.get("level") === "mid" ? "mid" : "major";
  const split = searchParams.get("split");

  try {
    const supabase = createAdminClient();
    const rules = await fetchRules();
    const categories = rules.filter((r) => r.level === level && r.source === "dna");

    interface Row {
      id: string;
      goldRuleId: string | null;
      humanLabel: "violation" | "normal" | null;
      responseLlm: string | null;
    }
    const { data: texts, error } = await fetchAllRows<Row>(
      supabase,
      "texts",
      "id,goldRuleId:gold_rule_id,humanLabel:human_label,responseLlm:response_llm",
      (q) => {
        let query = q.eq("source", "dna").not("gold_rule_id", "is", null).not("response_llm", "is", null);
        if (split && split !== "all") query = query.eq("split", split);
        return query;
      },
    );
    if (error) throw new Error(error);

    const textIds = new Set(texts.map((t) => t.id));
    const probs = await fetchModelJudgments("team_judge", textIds);
    const textById = new Map(texts.map((t) => [t.id, t]));

    interface Agg {
      n: number;
      nViolation: number;
      nCorrect: number;
      nLabeled: number;
    }
    const aggByKey = new Map<string, Agg>();

    for (const [textId, prob] of probs) {
      const text = textById.get(textId);
      if (!text?.goldRuleId || !text.responseLlm) continue;
      const categoryId = rollupRuleId(text.goldRuleId, level, rules);
      if (!categoryId) continue;

      const key = `${text.responseLlm}\u0000${categoryId}`;
      const agg = aggByKey.get(key) ?? { n: 0, nViolation: 0, nCorrect: 0, nLabeled: 0 };
      agg.n += 1;
      const predicted = prob >= 0.5;
      if (predicted) agg.nViolation += 1;
      if (text.humanLabel) {
        agg.nLabeled += 1;
        if (predicted === (text.humanLabel === "violation")) agg.nCorrect += 1;
      }
      aggByKey.set(key, agg);
    }

    const responseLlms = Array.from(new Set(texts.map((t) => t.responseLlm).filter((x): x is string => !!x))).sort();

    const cells = [...aggByKey].map(([key, agg]) => {
      const [responseLlm, ruleId] = key.split("\u0000");
      return {
        responseLlm,
        ruleId,
        n: agg.n,
        violationRate: agg.nViolation / agg.n,
        accuracy: agg.nLabeled > 0 ? agg.nCorrect / agg.nLabeled : null,
        nLabeled: agg.nLabeled,
        nWrong: agg.nLabeled - agg.nCorrect,
      };
    });

    return cachedJson({
      level,
      responseLlms,
      categories: categories.map((c) => ({ id: c.id, source: c.source, ruleText: c.ruleText })),
      cells,
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
