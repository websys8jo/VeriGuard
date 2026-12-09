import { createAdminClient } from "@/lib/supabase/admin";
import { CAUSE_LABELS, causeForK, type DiagnosisDetails, type K } from "@/lib/p3/causes";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const kParam = Number(new URL(request.url).searchParams.get("k"));
  const k: K = kParam === 1 || kParam === 3 ? kParam : 5;
  const { id } = await params;
  const supabase = createAdminClient();

  const [{ data: text, error: textError }, { data: diagnosis, error: diagError }] = await Promise.all([
    supabase
      .from("texts")
      .select("id, source, split, raw_text, context, human_label")
      .eq("id", id)
      .single(),
    supabase
      .from("diagnoses")
      .select("text_id, cause_code, cause_label, topk_threshold_used, details")
      .eq("text_id", id)
      .single(),
  ]);

  if (textError) {
    return Response.json({ error: textError.message }, { status: 404 });
  }
  if (diagError) {
    return Response.json({ error: "이 글은 P3 진단 대상(틀린 판정)이 아닙니다." }, { status: 404 });
  }

  const details = diagnosis.details as DiagnosisDetails;
  const causeCode = causeForK(details, k);
  const ruleIds = [details.gold_rule_id, details.retrieved_rule_id, details.default_rule_id].filter(
    (x): x is string => !!x,
  );
  const { data: rules, error: rulesError } = await supabase
    .from("rules")
    .select("id, rule_text")
    .in("id", ruleIds);
  if (rulesError) {
    return Response.json({ error: rulesError.message }, { status: 500 });
  }
  const ruleTextById = new Map((rules ?? []).map((r) => [r.id, r.rule_text]));
  const ruleRef = (id: string | null) => (id ? { id, ruleText: ruleTextById.get(id) ?? null } : null);

  return Response.json({
    text,
    diagnosis: {
      causeCode,
      causeLabel: CAUSE_LABELS[causeCode],
      topkThresholdUsed: k,
      details,
    },
    goldRule: ruleRef(details.gold_rule_id),
    retrievedRule: ruleRef(details.retrieved_rule_id),
    // Only meaningful (and only sent) when it differs from retrievedRule — the
    // "다른 후보 규칙 때문에 판정이 바뀜" branch of cause ① (shared_outputs/p3/README.md).
    defaultRule:
      details.default_rule_id && details.default_rule_id !== details.retrieved_rule_id
        ? ruleRef(details.default_rule_id)
        : null,
  });
}
