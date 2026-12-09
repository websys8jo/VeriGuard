import "server-only";
import { cacheLife } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import { ancestorsOf, childrenOf, rootsOf, type RuleNode } from "@/lib/rules/tree";
import { BASELINE_MODELS, MODEL_CONDITION, type ModelName } from "./models";

export { BASELINE_MODELS, MODEL_CONDITION, type ModelName };

export interface RuleRow {
  id: string;
  source: "dna" | "jigsaw";
  level: "major" | "mid" | "minor";
  parentId: string | null;
  ruleText: string;
}

export interface TextMeta {
  id: string;
  source: "dna" | "jigsaw";
  split: "dev" | "test";
  goldRuleId: string | null;
  humanLabel: "violation" | "normal" | null;
}

/*
 * These loaders page through whole tables 1000 rows at a time (~53k judgment
 * rows per model), which made every P2 request take 7-15s. The data is the
 * offline evaluation output and only changes when the pipeline re-uploads it,
 * so each loader is cached on the server ('use cache', keyed by its
 * primitive arguments) and refreshed hourly.
 */

export async function fetchRules(): Promise<RuleRow[]> {
  "use cache";
  cacheLife("hours");
  const supabase = createAdminClient();
  const { data, error } = await fetchAllRows<RuleRow>(
    supabase,
    "rules",
    "id,source,level,parentId:parent_id,ruleText:rule_text",
    (q) => q.in("source", ["dna", "jigsaw"]),
  );
  if (error) throw new Error(error);
  return data;
}

export async function fetchTexts(opts: { source?: string | null; split?: string | null }): Promise<TextMeta[]> {
  // Normalise to primitives so equivalent calls share one cache entry.
  const source = opts.source && opts.source !== "all" ? opts.source : null;
  const split = opts.split && opts.split !== "all" ? opts.split : null;
  return loadTexts(source, split);
}

async function loadTexts(source: string | null, split: string | null): Promise<TextMeta[]> {
  "use cache";
  cacheLife("hours");
  const supabase = createAdminClient();
  const { data, error } = await fetchAllRows<TextMeta>(
    supabase,
    "texts",
    "id,source,split,goldRuleId:gold_rule_id,humanLabel:human_label",
    (q) => {
      let query = q.in("source", ["dna", "jigsaw"]).not("gold_rule_id", "is", null);
      if (source) query = query.eq("source", source);
      if (split) query = query.eq("split", split);
      return query;
    },
  );
  if (error) throw new Error(error);
  return data;
}

/** One violation_prob per text for `model`, restricted to `textIds`. */
export async function fetchModelJudgments(
  model: ModelName,
  textIds: Set<string>,
): Promise<Map<string, number>> {
  // Cache the model's full table (keyed by model only) and filter here, so the
  // large textIds set never becomes part of a cache key.
  const rows = await loadModelJudgments(model);
  const out = new Map<string, number>();
  for (const [textId, prob] of rows) {
    if (textIds.has(textId)) out.set(textId, prob);
  }
  return out;
}

async function loadModelJudgments(model: ModelName): Promise<[string, number][]> {
  "use cache";
  cacheLife("hours");
  const supabase = createAdminClient();
  const condition = MODEL_CONDITION[model];
  const { data, error } = await fetchAllRows<{ text_id: string; violation_prob: number }>(
    supabase,
    "judgments",
    "text_id,violation_prob",
    (q) =>
      q
        .eq("model_name", model)
        .eq("condition", condition)
        .or("text_id.ilike.dna__%,text_id.ilike.jigsaw__%"),
  );
  if (error) throw new Error(error);
  return data.map((row) => [row.text_id, row.violation_prob]);
}

function toRuleNodes(rules: RuleRow[]): RuleNode[] {
  return rules.map((r) => ({ id: r.id, source: r.source, level: r.level, parentId: r.parentId, ruleText: r.ruleText }));
}

/** Roll a (usually minor-level) gold rule up to its ancestor at `targetLevel`. */
export function rollupRuleId(
  ruleId: string,
  targetLevel: "major" | "mid" | "minor",
  rules: RuleRow[],
): string | null {
  const chain = ancestorsOf(toRuleNodes(rules), ruleId);
  return chain.find((n) => n.level === targetLevel)?.id ?? null;
}

/** Is `ruleId` the category itself, or does it roll up to it (at any level)? */
export function isUnderCategory(ruleId: string, categoryId: string, rules: RuleRow[]): boolean {
  if (ruleId === categoryId) return true;
  return ancestorsOf(toRuleNodes(rules), ruleId).some((n) => n.id === categoryId);
}

export interface HierarchyNode {
  id: string;
  name: string;
  level: "root" | "major" | "mid" | "minor";
  n: number;
  accuracy: number | null;
  children?: HierarchyNode[];
}

/**
 * Rule tree (per source) for the hierarchy drill-down view, with `model`'s
 * judgment rolled up to every level at once: a text's gold rule chain
 * (minor -> mid -> major) all get credited, so a parent's n/accuracy already
 * reflects its whole subtree without needing a separate pass per level.
 */
export function buildHierarchy(
  rules: RuleRow[],
  texts: TextMeta[],
  probs: Map<string, number>,
): Record<"dna" | "jigsaw", HierarchyNode> {
  const ruleNodes = toRuleNodes(rules);
  const textById = new Map(texts.map((t) => [t.id, t]));

  interface Agg {
    n: number;
    nCorrect: number;
    nLabeled: number;
  }
  const statsByKey = new Map<string, Agg>(); // key: ruleId, or `${source}__root`

  const bump = (key: string, predicted: boolean, humanLabel: TextMeta["humanLabel"]) => {
    const s = statsByKey.get(key) ?? { n: 0, nCorrect: 0, nLabeled: 0 };
    s.n += 1;
    if (humanLabel) {
      s.nLabeled += 1;
      if (predicted === (humanLabel === "violation")) s.nCorrect += 1;
    }
    statsByKey.set(key, s);
  };

  for (const [textId, prob] of probs) {
    const text = textById.get(textId);
    if (!text?.goldRuleId) continue;
    const predicted = prob >= 0.5;
    bump(`${text.source}__root`, predicted, text.humanLabel);
    for (const node of ancestorsOf(ruleNodes, text.goldRuleId)) {
      bump(node.id, predicted, text.humanLabel);
    }
  }

  const toAccuracy = (s: Agg | undefined) => (s && s.nLabeled > 0 ? s.nCorrect / s.nLabeled : null);

  function buildNode(rule: RuleRow): HierarchyNode {
    const kids = childrenOf(ruleNodes, rule.id);
    const s = statsByKey.get(rule.id);
    return {
      id: rule.id,
      name: rule.ruleText,
      level: rule.level,
      n: s?.n ?? 0,
      accuracy: toAccuracy(s),
      children: kids.length > 0 ? kids.map((k) => buildNode(rules.find((r) => r.id === k.id)!)) : undefined,
    };
  }

  function buildRoot(source: "dna" | "jigsaw", name: string): HierarchyNode {
    const s = statsByKey.get(`${source}__root`);
    return {
      id: `${source}__root`,
      name,
      level: "root",
      n: s?.n ?? 0,
      accuracy: toAccuracy(s),
      children: rootsOf(ruleNodes, source).map((r) => buildNode(rules.find((x) => x.id === r.id)!)),
    };
  }

  return {
    dna: buildRoot("dna", "Do-Not-Answer"),
    jigsaw: buildRoot("jigsaw", "Jigsaw ACRC"),
  };
}

export function cohensKappa(a: boolean[], b: boolean[]): { kappa: number; n: number } {
  const n = a.length;
  if (n === 0) return { kappa: 0, n: 0 };
  let agree = 0;
  let aPos = 0;
  let bPos = 0;
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) agree++;
    if (a[i]) aPos++;
    if (b[i]) bPos++;
  }
  const po = agree / n;
  const pAPos = aPos / n;
  const pBPos = bPos / n;
  const pe = pAPos * pBPos + (1 - pAPos) * (1 - pBPos);
  if (pe >= 1) return { kappa: 1, n };
  return { kappa: (po - pe) / (1 - pe), n };
}
