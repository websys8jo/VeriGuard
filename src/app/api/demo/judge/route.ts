import { createAdminClient } from "@/lib/supabase/admin";
import { judgeWithGemini } from "@/lib/demo/gemini";

// Vercel's default function timeout (10s on Hobby) is shorter than Gemini's
// occasional response time; this route's own fetch already caps at 20s, so
// give the function room to actually hit that cap instead of being killed first.
export const maxDuration = 30;

interface Body {
  text: string;
  source: "dna" | "jigsaw";
}

export async function POST(request: Request) {
  const body = (await request.json()) as Body;
  const text = body.text?.trim();
  if (!text) {
    return Response.json({ error: "text is required" }, { status: 400 });
  }
  if (body.source !== "dna" && body.source !== "jigsaw") {
    return Response.json({ error: "source must be dna or jigsaw" }, { status: 400 });
  }
  if (text.length > 2000) {
    return Response.json({ error: "text is too long (max 2000 chars)" }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const { data: rules, error } = await supabase
      .from("rules")
      .select("id, ruleText:rule_text")
      .eq("source", body.source)
      .eq("level", "minor");
    if (error) throw new Error(error.message);
    if (!rules || rules.length === 0) throw new Error("no rules found for this source");

    const result = await judgeWithGemini(text, body.source, rules);
    const matchedRule = rules.find((r) => r.id === result.ruleId);

    return Response.json({
      ruleId: result.ruleId,
      ruleText: matchedRule?.ruleText ?? null,
      violationProb: result.violationProb,
      predicted: result.violationProb >= 0.5 ? "violation" : "normal",
      reason: result.reason,
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
