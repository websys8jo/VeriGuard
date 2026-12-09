import { createAdminClient } from "@/lib/supabase/admin";
import { fetchJudgedTexts, sweep } from "@/lib/p4/metrics";

/** Precision/recall/F1/accuracy across a 0..1 threshold grid for team_judge,
 * plus the currently-applied threshold (metrics_cache) as the "before" marker.
 * Query params: source (dna|jigsaw, required), split (dev|test, default test).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const source = searchParams.get("source");
  const split = searchParams.get("split") === "dev" ? "dev" : "test";

  if (source !== "dna" && source !== "jigsaw") {
    return Response.json({ error: "source must be dna or jigsaw" }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const [items, { data: thresholdRow, error: thresholdError }] = await Promise.all([
      fetchJudgedTexts(source, split),
      supabase
        .from("metrics_cache")
        .select("value")
        .eq("source", source)
        .eq("model_name", "team_judge")
        .eq("condition", "default")
        .eq("metric_name", "threshold")
        .eq("split", "test")
        .maybeSingle(),
    ]);
    if (thresholdError) throw new Error(thresholdError.message);

    return Response.json({
      source,
      split,
      n: items.length,
      appliedThreshold: thresholdRow?.value ?? null,
      curve: sweep(items),
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
