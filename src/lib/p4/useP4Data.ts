"use client";

import { useFetch } from "@/lib/useFetch";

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

export interface ThresholdSweepResponse {
  source: "dna" | "jigsaw";
  split: "dev" | "test";
  n: number;
  appliedThreshold: number | null;
  curve: ConfusionMetrics[];
}

export function useThresholdSweep(params: { source: "dna" | "jigsaw"; split: "dev" | "test" } | null) {
  return useFetch<ThresholdSweepResponse>(
    params ? `/api/p4/threshold-sweep?source=${params.source}&split=${params.split}` : null,
  );
}

export interface FlippedItem {
  textId: string;
  humanLabel: "violation" | "normal";
  prob: number;
  beforePredicted: boolean;
  afterPredicted: boolean;
}

export interface ThresholdCompareResponse {
  source: "dna" | "jigsaw";
  split: "dev" | "test";
  before: ConfusionMetrics;
  after: ConfusionMetrics;
  flipped: FlippedItem[];
}

export function useThresholdCompare(
  params: { source: "dna" | "jigsaw"; split: "dev" | "test"; before: number; after: number } | null,
) {
  return useFetch<ThresholdCompareResponse>(
    params
      ? `/api/p4/threshold-compare?source=${params.source}&split=${params.split}&before=${params.before}&after=${params.after}`
      : null,
  );
}

export interface RuleRevision {
  id: number;
  rule_id: string;
  author: string | null;
  before_text: string;
  after_text: string;
  before_examples: unknown[];
  after_examples: unknown[];
  before_metrics: Record<string, number>;
  after_metrics: Record<string, number>;
  created_at: string;
}

export function useRevisions(ruleId: string | null, version = 0) {
  return useFetch<{ revisions: RuleRevision[] }>(ruleId ? `/api/p4/revisions?rule_id=${encodeURIComponent(ruleId)}&version=${version}` : null, false);
}

export async function createRevision(body: {
  ruleId: string;
  author: string;
  beforeText: string;
  afterText: string;
}, operatorToken: string): Promise<{ revision?: RuleRevision; error?: string }> {
  const res = await fetch("/api/p4/revisions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${operatorToken}` },
    body: JSON.stringify(body),
  });
  const result = await res.json().catch(() => ({ error: `저장 요청 실패 (${res.status})` }));
  if (!res.ok) throw new Error(result.error || `저장 요청 실패 (${res.status})`);
  return result;
}
