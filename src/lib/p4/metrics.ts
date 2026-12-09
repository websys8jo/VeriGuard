import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";

export interface JudgedText {
  id: string;
  humanLabel: "violation" | "normal";
  prob: number;
}

/** team_judge's default-condition probability for every text in `source`/`split`
 * that has a human label — the universe a threshold sweep is computed over. */
export async function fetchJudgedTexts(source: "dna" | "jigsaw", split: "dev" | "test"): Promise<JudgedText[]> {
  const { data, error } = await fetchAllRows<{
    text_id: string;
    violation_prob: number;
    texts: { human_label: "violation" | "normal" | null };
  }>(createAdminClient(), "judgments",
    "text_id,violation_prob,texts!inner(source,split,human_label,gold_rule_id)",
    (q) => q.eq("model_name", "team_judge").eq("condition", "default")
      .eq("texts.source", source).eq("texts.split", split)
      .not("texts.gold_rule_id", "is", null).not("texts.human_label", "is", null));
  if (error) throw new Error(error);
  return data.flatMap((row) => row.texts.human_label
    ? [{ id: row.text_id, humanLabel: row.texts.human_label, prob: row.violation_prob }]
    : []);
}

export interface ConfusionMetrics {
  threshold: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  n: number;
}

export function confusionAt(items: JudgedText[], threshold: number): ConfusionMetrics {
  let tp = 0,
    fp = 0,
    tn = 0,
    fn = 0;
  for (const item of items) {
    const predicted = item.prob >= threshold;
    const actual = item.humanLabel === "violation";
    if (predicted && actual) tp++;
    else if (predicted && !actual) fp++;
    else if (!predicted && actual) fn++;
    else tn++;
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const accuracy = items.length > 0 ? (tp + tn) / items.length : 0;
  return { threshold, tp, fp, tn, fn, precision, recall, f1, accuracy, n: items.length };
}

/** Precision/recall/F1/accuracy at a fixed grid of thresholds, for the curve chart. */
export function sweep(items: JudgedText[], steps = 51): ConfusionMetrics[] {
  const curve: ConfusionMetrics[] = [];
  for (let i = 0; i < steps; i++) {
    curve.push(confusionAt(items, i / (steps - 1)));
  }
  return curve;
}

export interface FlippedItem {
  textId: string;
  humanLabel: "violation" | "normal";
  prob: number;
  beforePredicted: boolean;
  afterPredicted: boolean;
}

/** Texts whose predicted label changes between the two thresholds — exactly the
 * items with prob in [min(before,after), max(before,after)). */
export function flippedBetween(items: JudgedText[], before: number, after: number): FlippedItem[] {
  const out: FlippedItem[] = [];
  for (const item of items) {
    const beforePredicted = item.prob >= before;
    const afterPredicted = item.prob >= after;
    if (beforePredicted !== afterPredicted) {
      out.push({ textId: item.id, humanLabel: item.humanLabel, prob: item.prob, beforePredicted, afterPredicted });
    }
  }
  out.sort((a, b) => b.prob - a.prob);
  return out;
}
