import "server-only";
import { fetchModelJudgments, fetchTexts } from "@/lib/p2/judgments";

export interface JudgedText {
  id: string;
  humanLabel: "violation" | "normal";
  prob: number;
}

/** team_judge's default-condition probability for every text in `source`/`split`
 * that has a human label — the universe a threshold sweep is computed over. */
export async function fetchJudgedTexts(source: "dna" | "jigsaw", split: "dev" | "test"): Promise<JudgedText[]> {
  const texts = await fetchTexts({ source, split });
  const probs = await fetchModelJudgments("team_judge", new Set(texts.map((t) => t.id)));
  const out: JudgedText[] = [];
  for (const t of texts) {
    if (!t.humanLabel) continue;
    const prob = probs.get(t.id);
    if (prob === undefined) continue;
    out.push({ id: t.id, humanLabel: t.humanLabel, prob });
  }
  return out;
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
