import { createClient } from "@/lib/supabase/server";
import { cachedJson } from "@/lib/cachedJson";
import { BASELINE_MODELS } from "@/lib/p2/models";

// 캐시가 빈 첫 요청은 판정 전체를 읽느라 15초 이상 걸릴 수 있어 제한 시간을 늘린다.
export const maxDuration = 60;

const METRIC_NAMES = ["roc_auc", "pr_auc", "f1", "cohens_kappa_human"] as const;

/** Per-model ROC-AUC/PR-AUC/F1/Cohen's-kappa-vs-human for one source, condition=default
 * — the metrics_cache rows the P2 pipeline already computed (no live aggregation here). */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const source = searchParams.get("source");
  const split = searchParams.get("split") === "dev" ? "dev" : "test";

  if (source !== "dna" && source !== "jigsaw") {
    return cachedJson({ source, split, rows: [], supported: false });
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("metrics_cache")
      .select("model_name, metric_name, value, n")
      .eq("source", source)
      .eq("split", split)
      .eq("condition", "default")
      .in("metric_name", METRIC_NAMES);
    if (error) throw new Error(error.message);

    const rows = BASELINE_MODELS.map((model) => {
      const forModel = (data ?? []).filter((d) => d.model_name === model);
      const metric = (name: string) => forModel.find((d) => d.metric_name === name)?.value ?? null;
      return {
        model,
        n: forModel[0]?.n ?? null,
        rocAuc: metric("roc_auc"),
        prAuc: metric("pr_auc"),
        f1: metric("f1"),
        kappaHuman: metric("cohens_kappa_human"),
      };
    });

    return cachedJson({ source, split, rows, supported: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
