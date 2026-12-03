// Shared between server (route handlers) and client components — no "server-only".

export const CAUSE_CODES = [1, 2, 3, 4] as const;
export type CauseCode = (typeof CAUSE_CODES)[number];

export const CAUSE_LABELS: Record<CauseCode, string> = {
  1: "규칙 찾기 문제",
  2: "라벨 확인 필요",
  3: "규칙 문장 문제",
  4: "판정 모델 문제",
};

// Categorical slots 1/2/3/4 (blue/orange/aqua/yellow), defined as --cause-1..4 in
// globals.css (light + dark) — fixed order, not re-cycled. Passes the
// adjacent-pair CVD/contrast gates for a stacked bar in both modes (see
// dataviz skill's palette.md).
export const CAUSE_BG_CLASS: Record<CauseCode, string> = {
  1: "bg-cause-1",
  2: "bg-cause-2",
  3: "bg-cause-3",
  4: "bg-cause-4",
};

// Label text inside a filled segment: white, except near-black on the yellow slot
// (palette.md: "white, except #0b0b0b on yellow and warning").
export const CAUSE_LABEL_TEXT: Record<CauseCode, string> = {
  1: "#ffffff",
  2: "#ffffff",
  3: "#ffffff",
  4: "#0b0b0b",
};

export type K = 1 | 3 | 5;
export const K_OPTIONS: K[] = [1, 3, 5];

export interface DiagnosisDetails {
  source: "dna" | "jigsaw";
  split: "dev" | "test";
  model_name: string;
  human_label: "violation" | "normal";
  predicted_label: "violation" | "normal";
  gold_rule_id: string;
  retrieved_rule_id: string | null;
  // The candidate BFS actually picked as the default-condition winner (highest
  // violation_prob among candidates) — can differ from retrieved_rule_id (BFS's
  // #1) when a tie/priority rule in the judge model swaps the winner. Only
  // meaningful when it differs from retrieved_rule_id (12/02 addition).
  default_rule_id: string | null;
  // Which of cause ①'s two branches, only set when the stored cause is 1:
  // "정답 규칙이 후보 상위 k 밖" (gold missed the candidate shortlist) vs a
  // different candidate winning out over gold (fixed_by_gold = true in that case).
  cause1_type: string | null;
  cause_k1: CauseCode;
  cause_k3: CauseCode;
  cause_k5: CauseCode;
  gold_rank: number | null;
  fixed_by_gold: boolean;
  p_llama: number;
  p_qwen: number;
  p_sg: number;
  p_team: number;
  p_rso_sg: number;
  p_rso_team: number;
  reason: string;
}

/** The cause stored for a given k (1/3/5) — recomputing this is the whole point of
 * letting the user change k on screen, per the diagnoses.details README. */
export function causeForK(details: DiagnosisDetails, k: K): CauseCode {
  if (k === 1) return details.cause_k1;
  if (k === 3) return details.cause_k3;
  return details.cause_k5;
}
