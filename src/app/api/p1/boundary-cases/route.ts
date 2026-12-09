import { createAdminClient } from "@/lib/supabase/admin";
import { snapToGrid } from "@/lib/rules/grid";

/**
 * Texts whose BFS-found rule flips at the grid tau bracket nearest the
 * requested tau (i.e. tau_low <= tau < tau_high for the surrounding step).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tauParam = Number(searchParams.get("tau") ?? "0.3");
  const tauLow = snapToGrid(tauParam);
  const source = searchParams.get("source");
  const split = searchParams.get("split");

  const supabase = createAdminClient();
  let query = supabase
    .from("p1_boundary_cases")
    .select("text_id, tau_low, tau_high, rule_id_low, rule_id_high, texts!inner(source,split)")
    .eq("tau_low", tauLow)
    .limit(200);
  if (source) query = query.eq("texts.source", source);
  if (split) query = query.eq("texts.split", split);
  const { data, error } = await query;

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
  return Response.json(data);
}
