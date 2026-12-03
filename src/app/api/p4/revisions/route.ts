import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ruleId = searchParams.get("rule_id");

  const supabase = createAdminClient();
  let query = supabase
    .from("rule_revisions")
    .select("id, rule_id, author, before_text, after_text, before_examples, after_examples, before_metrics, after_metrics, created_at")
    .order("created_at", { ascending: false });
  if (ruleId) query = query.eq("rule_id", ruleId);

  const { data, error } = await query;
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ revisions: data });
}

interface CreateBody {
  ruleId: string;
  author: string;
  beforeText: string;
  afterText: string;
  beforeExamples?: unknown[];
  afterExamples?: unknown[];
}

/** Saves a rule-text edit proposal. after_metrics stays empty — there's no
 * live re-judge wired up yet (needs an inference server), so "effect on
 * metrics" can't be measured until one is. before_metrics snapshots the
 * model's current test-split performance on this rule's source, for context. */
export async function POST(request: Request) {
  const body = (await request.json()) as CreateBody;
  if (!body.ruleId || !body.beforeText || !body.afterText) {
    return Response.json({ error: "ruleId, beforeText, afterText are required" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: rule, error: ruleError } = await supabase
    .from("rules")
    .select("source")
    .eq("id", body.ruleId)
    .single();
  if (ruleError) return Response.json({ error: ruleError.message }, { status: 404 });

  const { data: metricsRows, error: metricsError } = await supabase
    .from("metrics_cache")
    .select("metric_name, value")
    .eq("source", rule.source)
    .eq("model_name", "team_judge")
    .eq("condition", "default")
    .eq("split", "test");
  if (metricsError) return Response.json({ error: metricsError.message }, { status: 500 });
  const beforeMetrics = Object.fromEntries((metricsRows ?? []).map((m) => [m.metric_name, m.value]));

  const { data, error } = await supabase
    .from("rule_revisions")
    .insert({
      rule_id: body.ruleId,
      author: body.author || null,
      before_text: body.beforeText,
      after_text: body.afterText,
      before_examples: body.beforeExamples ?? [],
      after_examples: body.afterExamples ?? [],
      before_metrics: beforeMetrics,
      after_metrics: {},
    })
    .select()
    .single();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ revision: data }, { status: 201 });
}
