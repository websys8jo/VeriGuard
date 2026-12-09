import { confusionAt, fetchJudgedTexts, flippedBetween } from "@/lib/p4/metrics";

/** Exact (non-grid-snapped) before/after metrics at two thresholds, plus the
 * texts whose predicted label flips between them.
 * Query params: source (dna|jigsaw, required), split (dev|test, default test),
 * before, after (0..1, required).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const source = searchParams.get("source");
  const split = searchParams.get("split") === "dev" ? "dev" : "test";
  const before = Number(searchParams.get("before"));
  const after = Number(searchParams.get("after"));

  if (source !== "dna" && source !== "jigsaw") {
    return Response.json({ error: "source must be dna or jigsaw" }, { status: 400 });
  }
  if (!searchParams.has("before") || !searchParams.has("after") ||
      !Number.isFinite(before) || !Number.isFinite(after) || before < 0 || before > 1 || after < 0 || after > 1) {
    return Response.json({ error: "before/after must be numbers" }, { status: 400 });
  }

  try {
    const items = await fetchJudgedTexts(source, split);
    return Response.json({
      source,
      split,
      before: confusionAt(items, before),
      after: confusionAt(items, after),
      flipped: flippedBetween(items, before, after),
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
