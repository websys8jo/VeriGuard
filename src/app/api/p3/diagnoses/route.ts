import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import { causeForK, type DiagnosisDetails, type K } from "@/lib/p3/causes";

interface DiagnosisRow {
  text_id: string;
  details: DiagnosisDetails;
}

/**
 * All P3 diagnoses (dev-only), with cause recomputed for the requested k
 * (1/3/5 — the "화면에서 k를 바꾸면 이 값으로 다시 셈" from shared_outputs/p3/README.md).
 * Query params: source (all|dna|jigsaw), k (1|3|5, default 5), cause (1-4).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const source = searchParams.get("source");
  const kParam = Number(searchParams.get("k"));
  const k: K = kParam === 1 || kParam === 3 ? kParam : 5;
  const causeParam = Number(searchParams.get("cause"));
  const causeFilter = [1, 2, 3, 4].includes(causeParam) ? causeParam : null;

  try {
    const supabase = createAdminClient();
    const { data, error } = await fetchAllRows<DiagnosisRow>(
      supabase,
      "diagnoses",
      "text_id,details",
      undefined,
      "text_id",
    );
    if (error) throw new Error(error);

    const summary = {
      dna: { 1: 0, 2: 0, 3: 0, 4: 0 },
      jigsaw: { 1: 0, 2: 0, 3: 0, 4: 0 },
    };
    const items: {
      textId: string;
      source: "dna" | "jigsaw";
      split: "dev" | "test";
      humanLabel: string;
      predictedLabel: string;
      goldRuleId: string;
      retrievedRuleId: string | null;
      causeCode: number;
      goldRank: number | null;
      fixedByGold: boolean;
      reason: string;
    }[] = [];

    for (const row of data) {
      const d = row.details;
      const causeCode = causeForK(d, k);
      summary[d.source][causeCode] += 1;

      if (source && source !== "all" && d.source !== source) continue;
      if (causeFilter !== null && causeCode !== causeFilter) continue;

      items.push({
        textId: row.text_id,
        source: d.source,
        split: d.split,
        humanLabel: d.human_label,
        predictedLabel: d.predicted_label,
        goldRuleId: d.gold_rule_id,
        retrievedRuleId: d.retrieved_rule_id,
        causeCode,
        goldRank: d.gold_rank,
        fixedByGold: d.fixed_by_gold,
        reason: d.reason,
      });
    }

    return Response.json({ k, summary, items });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
