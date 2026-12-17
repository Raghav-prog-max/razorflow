import { BASE_FAILURE, FAILURE_REASONS } from "./reference.ts";
import type { Rng } from "./rng.ts";

export type MethodType = "UPI" | "CARD" | "NETBANKING" | "WALLET";

export const FEE_RATE: Record<MethodType, number> = { UPI: 0, CARD: 0.02, NETBANKING: 0.019, WALLET: 0.019 };
const LATENCY: Record<MethodType, [number, number]> = {
  UPI: [240, 0.35], CARD: [185, 0.3], NETBANKING: [430, 0.35], WALLET: [150, 0.3],
};

/**
 * The simulated acquirer behind demo and TEST payments. In TEST an amount ending
 * in 13 paise always fails — the documented way to exercise failure handling.
 */
export function simulateGateway(rng: Rng, method: MethodType, amountPaise: number, environment: "TEST" | "LIVE") {
  const latencyMs = Math.round(rng.logNormal(LATENCY[method][0], LATENCY[method][1]));
  if (environment === "TEST" && amountPaise % 100 === 13) {
    return { ok: false as const, latencyMs, reason: "Card declined by issuer (test amount ending in 13 paise)" };
  }
  if (rng.chance(BASE_FAILURE[method] ?? 0.015)) {
    return { ok: false as const, latencyMs: latencyMs + rng.int(80, 260), reason: rng.pick(FAILURE_REASONS[method]!) };
  }
  return { ok: true as const, latencyMs };
}

export function fees(method: MethodType, amountPaise: number) {
  const fee = Math.round(amountPaise * FEE_RATE[method]);
  return { fee, tax: Math.round(fee * 0.18) };
}
