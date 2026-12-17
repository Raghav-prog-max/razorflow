import { FEATURE_LABELS, type FeatureName, type FeatureVector } from "./risk-features.ts";

export interface RiskReason {
  feature: FeatureName;
  label: string;
  /** Points (or model log-odds share, scaled to points) this feature added. */
  contribution: number;
}

export interface RiskScore {
  score: number;
  level: "LOW" | "MEDIUM" | "HIGH";
  decision: "APPROVE" | "REVIEW" | "BLOCK";
  reasons: RiskReason[];
  modelVersion: string;
}

export const RULES_VERSION = "rules-v1";

/** Thresholds shared by every scorer, so moving from rules to a model changes scores, not policy. */
export function classify(score: number): Pick<RiskScore, "level" | "decision"> {
  if (score >= 85) return { level: "HIGH", decision: "BLOCK" };
  if (score >= 60) return { level: "HIGH", decision: "REVIEW" };
  if (score >= 30) return { level: "MEDIUM", decision: "APPROVE" };
  return { level: "LOW", decision: "APPROVE" };
}

/**
 * The hand-written scorer the platform started with. It is what runs when the ML
 * service is unreachable, and the baseline the trained model is measured against.
 */
export function rulesScore(f: FeatureVector): RiskScore {
  const points: Partial<Record<FeatureName, number>> = {};
  if (f.amount_log >= 4) points.amount_log = 18; // ≥ ₹10,000
  else if (f.amount_log >= 3.7) points.amount_log = 8;
  if (f.new_device) points.new_device = 14;
  if (f.device_velocity_1h >= 3) points.device_velocity_1h = Math.min(30, 8 * f.device_velocity_1h);
  if (f.geo_mismatch) points.geo_mismatch = 12;
  if (f.foreign_ip) points.foreign_ip = 22;
  if (f.night_hour) points.night_hour = 8;
  if (f.customer_tenure_days < 2) points.customer_tenure_days = 8;
  if (f.amount_vs_customer_avg >= 4) points.amount_vs_customer_avg = 10;

  const reasons = (Object.entries(points) as [FeatureName, number][])
    .map(([feature, contribution]) => ({ feature, label: FEATURE_LABELS[feature], contribution }))
    .sort((a, b) => b.contribution - a.contribution);
  const score = Math.min(99, 4 + reasons.reduce((a, r) => a + r.contribution, 0));
  return { score, ...classify(score), reasons: reasons.slice(0, 4), modelVersion: RULES_VERSION };
}
