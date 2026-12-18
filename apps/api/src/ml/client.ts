import { env } from "../config/env.ts";
import type { FeatureVector } from "../domain/risk-features.ts";
import { type RiskReason, type RiskScore, classify, rulesScore } from "../domain/risk-rules.ts";
import { log } from "../lib/logger.ts";

/**
 * The ML service is a dependency, not a single point of failure: every call has a
 * deadline, and a scoring failure falls back to the rules scorer, labelled as such.
 */
async function call<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  const res = await fetch(`${env.ML_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`ML ${path} → ${res.status}`);
  return (await res.json()) as T;
}

let lastFailureLog = 0;
function noteFailure(path: string, err: unknown) {
  if (Date.now() - lastFailureLog > 60_000) {
    lastFailureLog = Date.now();
    log.warn("ml service unavailable", { path, err: String(err) });
  }
}

export async function scoreRisk(features: FeatureVector[]): Promise<RiskScore[]> {
  try {
    const out = await call<{ scores: { score: number; reasons: RiskReason[]; model_version: string }[] }>("/v1/risk/score", { rows: features }, 1500);
    // The model supplies the score; policy (levels, block/review thresholds) stays in one place: classify().
    return out.scores.map((s) => ({ score: s.score, ...classify(s.score), reasons: s.reasons, modelVersion: s.model_version }));
  } catch (err) {
    noteFailure("/v1/risk/score", err);
    return features.map((f) => ({ ...rulesScore(f), modelVersion: "rules-v1 (ML offline)" }));
  }
}

/** Read-only ML calls (model card, forecasts, anomalies): `null` when the service is down. */
export async function mlGet<T>(path: string, timeoutMs = 3000): Promise<T | null> {
  try {
    return await call<T>(path, undefined, timeoutMs);
  } catch (err) {
    noteFailure(path, err);
    return null;
  }
}

export async function mlPost<T>(path: string, body: unknown, timeoutMs = 8000): Promise<T | null> {
  try {
    return await call<T>(path, body, timeoutMs);
  } catch (err) {
    noteFailure(path, err);
    return null;
  }
}
