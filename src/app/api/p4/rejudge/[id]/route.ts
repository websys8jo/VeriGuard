import { rejudgeAuthError } from "@/lib/p4/rejudgeAuth";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = rejudgeAuthError(request);
  if (authError) return authError;
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return Response.json({ error: "Supabase 서버 설정이 없습니다." }, { status: 503 });
  }
  const { id } = await params;
  if (!UUID.test(id)) return Response.json({ error: "올바른 작업 ID가 아닙니다." }, { status: 400 });

  const { data, error } = await createAdminClient()
    .from("p4_inference_jobs")
    .select("id,status,source,split,rule_id,revised_rule,limit_texts,created_at,started_at,finished_at,result,error")
    .eq("id", id).maybeSingle();
  if (error) return Response.json({ error: "작업 상태를 읽지 못했습니다." }, { status: 503 });
  if (!data) return Response.json({ error: "작업을 찾을 수 없습니다." }, { status: 404 });
  return Response.json({ job: data }, { headers: { "Cache-Control": "no-store" } });
}
