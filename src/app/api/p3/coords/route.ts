import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import { causeForK, type DiagnosisDetails, type K } from "@/lib/p3/causes";

interface CoordRow {
  textId: string;
  source: "dna" | "jigsaw";
  split: "dev" | "test";
  x: number;
  y: number;
}

interface DiagnosisRow {
  text_id: string;
  details: DiagnosisDetails;
}

/** 2D embedding map of every *diagnosed* (= wrongly judged) text, for the P3
 * "오판이 몰린 영역" area-select view. Only dna/jigsaw have text_coords rows
 * (ProsocialDialog was never embedded for this — see pipeline/load_coords.py),
 * and diagnoses only cover dev, so this is a dev-only, dna/jigsaw-only map. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const source = searchParams.get("source");
  const kParam = Number(searchParams.get("k"));
  const k: K = kParam === 1 || kParam === 3 ? kParam : 5;

  try {
    const supabase = createAdminClient();

    const [{ data: coords, error: coordsError }, { data: diagnoses, error: diagError }] = await Promise.all([
      fetchAllRows<CoordRow>(
        supabase,
        "text_coords",
        "textId:text_id,source,split,x,y",
        (q) => {
          let query = q.eq("split", "dev");
          if (source && source !== "all") query = query.eq("source", source);
          return query;
        },
        "text_id",
      ),
      fetchAllRows<DiagnosisRow>(supabase, "diagnoses", "text_id,details", undefined, "text_id"),
    ]);
    if (coordsError) throw new Error(coordsError);
    if (diagError) throw new Error(diagError);

    const coordByTextId = new Map(coords.map((c) => [c.textId, c]));

    const points = diagnoses
      .map((row) => {
        const coord = coordByTextId.get(row.text_id);
        if (!coord) return null;
        const d = row.details;
        return {
          textId: row.text_id,
          source: d.source,
          split: d.split,
          x: coord.x,
          y: coord.y,
          causeCode: causeForK(d, k),
          goldRuleId: d.gold_rule_id,
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    return Response.json({ k, points });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
