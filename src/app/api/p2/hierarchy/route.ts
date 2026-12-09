import { buildHierarchy, fetchModelJudgments, fetchRules, fetchTexts, type ModelName } from "@/lib/p2/judgments";
import { cachedJson } from "@/lib/cachedJson";

// 캐시가 빈 첫 요청은 판정 전체를 읽느라 15초 이상 걸릴 수 있어 제한 시간을 늘린다.
export const maxDuration = 60;

/**
 * Full rule tree (DNA + Jigsaw) with `model`'s judgment rolled up to every
 * level at once, for the hierarchy drill-down (icicle) view. Query params:
 * model (required), split.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const model = searchParams.get("model") as ModelName | null;
  const split = searchParams.get("split");

  if (!model) {
    return Response.json({ error: "model required" }, { status: 400 });
  }

  try {
    const rules = await fetchRules();
    const texts = await fetchTexts({ source: null, split });
    const textIds = new Set(texts.map((t) => t.id));
    const probs = await fetchModelJudgments(model, textIds);

    const sources = buildHierarchy(rules, texts, probs);
    return cachedJson({ model, sources });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
