import { rejudgeAuthError } from "@/lib/p4/rejudgeAuth";
import { createAdminClient } from "@/lib/supabase/admin";

interface CreateJobBody {
  source?: unknown;
  ruleId?: unknown;
  revisedRule?: unknown;
  limitTexts?: unknown;
}

export async function POST(request: Request) {
  const authError = rejudgeAuthError(request);
  if (authError) return authError;
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return Response.json({ error: "Supabase 서버 설정이 없습니다." }, { status: 503 });
  }

  let body: CreateJobBody;
  try {
    body = (await request.json()) as CreateJobBody;
  } catch {
    return Response.json({ error: "올바른 JSON 요청이 필요합니다." }, { status: 400 });
  }
  const { source, ruleId, revisedRule, limitTexts } = body;
  if ((source !== "dna" && source !== "jigsaw") ||
      typeof ruleId !== "string" || !ruleId ||
      typeof revisedRule !== "string" || !revisedRule.trim() || revisedRule.length > 4000 ||
      (limitTexts !== undefined && limitTexts !== null &&
       (!Number.isInteger(limitTexts) || (limitTexts as number) < 1 || (limitTexts as number) > 5000))) {
    return Response.json({ error: "출처, 최하위 규칙, 수정 문장 또는 시범 건수를 확인해 주세요." },
      { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: rule, error: ruleError } = await supabase
    .from("rules").select("id,source,level,rule_text").eq("id", ruleId).maybeSingle();
  if (ruleError || !rule || rule.source !== source || rule.level !== "minor") {
    return Response.json({ error: "해당 출처의 최하위 규칙을 찾을 수 없습니다." }, { status: 400 });
  }
  if (revisedRule.trim() === rule.rule_text.trim()) {
    return Response.json({ error: "기존 규칙과 다른 문장을 입력해 주세요." }, { status: 400 });
  }

  const { count, error: countError } = await supabase
    .from("p4_inference_jobs").select("id", { count: "exact", head: true })
    .in("status", ["queued", "running"]);
  if (countError) return Response.json({ error: "P4 작업 대기열을 확인할 수 없습니다." }, { status: 503 });
  if ((count ?? 0) >= 5) {
    return Response.json({ error: "이미 대기 중인 작업이 많습니다. 잠시 후 다시 시도해 주세요." },
      { status: 429 });
  }

  const { data, error } = await supabase.from("p4_inference_jobs").insert({
    source, split: "dev", rule_id: ruleId, revised_rule: revisedRule.trim(),
    limit_texts: limitTexts ?? null,
  }).select("id,status").single();
  if (error || !data) {
    return Response.json({ error: "P4 작업을 등록하지 못했습니다." }, { status: 503 });
  }
  return Response.json({ id: data.id, status: data.status }, {
    status: 202, headers: { "Cache-Control": "no-store" },
  });
}
