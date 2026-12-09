"use client";

import { useFetch } from "@/lib/useFetch";
import type { DiagnosisDetails, K } from "./causes";

export interface DiagnosisItem {
  textId: string;
  source: "dna" | "jigsaw";
  split: "dev" | "test";
  humanLabel: string;
  predictedLabel: string;
  goldRuleId: string;
  retrievedRuleId: string | null;
  causeCode: 1 | 2 | 3 | 4;
  goldRank: number | null;
  fixedByGold: boolean;
  reason: string;
}

export interface DiagnosesResponse {
  k: K;
  summary: { dna: Record<1 | 2 | 3 | 4, number>; jigsaw: Record<1 | 2 | 3 | 4, number> };
  items: DiagnosisItem[];
}

function qs(params: Record<string, string | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v) sp.set(k, v);
  }
  return sp.toString();
}

export function useDiagnoses(params: { source: string; k: K; cause: number | null }) {
  return useFetch<DiagnosesResponse>(
    `/api/p3/diagnoses?${qs({ source: params.source, k: String(params.k), cause: params.cause ? String(params.cause) : null })}`,
    false,
  );
}

export interface TextDetailResponse {
  text: {
    id: string;
    source: "dna" | "jigsaw";
    split: "dev" | "test";
    raw_text: string;
    context: string | null;
    human_label: string | null;
  };
  diagnosis: {
    causeCode: 1 | 2 | 3 | 4;
    causeLabel: string;
    topkThresholdUsed: number | null;
    details: DiagnosisDetails;
  };
  goldRule: { id: string; ruleText: string | null };
  retrievedRule: { id: string; ruleText: string | null } | null;
  defaultRule: { id: string; ruleText: string | null } | null;
}

export function useTextDiagnosis(textId: string | null, k: K) {
  return useFetch<TextDetailResponse>(textId ? `/api/p3/text/${encodeURIComponent(textId)}?k=${k}` : null, false);
}

export interface CoordPoint {
  textId: string;
  source: "dna" | "jigsaw";
  split: "dev" | "test";
  x: number;
  y: number;
  causeCode: 1 | 2 | 3 | 4;
  goldRuleId: string;
}

export interface CoordsResponse {
  k: K;
  points: CoordPoint[];
}

export function useCoords(params: { source: string; k: K }) {
  return useFetch<CoordsResponse>(`/api/p3/coords?${qs({ source: params.source, k: String(params.k) })}`, false);
}
