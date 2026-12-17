import { prisma } from "../../lib/prisma.ts";
import { mlPost } from "../../ml/client.ts";
import { methodBreakdown } from "../analytics/service.ts";
import { FINAL, type Scope, base, dailyVolume, daysAgo, failureSegments, inr, pct } from "./queries.ts";
import type { Intent } from "./types.ts";

export type Severity = "INFO" | "SUCCESS" | "WARNING" | "CRITICAL";

export interface Insight {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  source: string;
  intent?: Intent;
  href?: string;
}

const METHOD_NAME: Record<string, string> = { UPI: "UPI", CARD: "Card", NETBANKING: "Netbanking", WALLET: "Wallet" };
const cache = new Map<string, { at: number; items: Insight[] }>();

/** Cards the overview surfaces on its own. Each one is computed, never written by hand. */
export async function insights(s: Scope): Promise<Insight[]> {
  const key = `${s.merchantId}:${s.environment}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.items;
  const now = new Date();
  const out: Insight[] = [];

  const [thisWeek, lastWeek, month, seg, velocity, pending, hooks, cardHours] = await Promise.all([
    methodBreakdown(s, daysAgo(7, now), now),
    methodBreakdown(s, daysAgo(14, now), daysAgo(7, now)),
    methodBreakdown(s, daysAgo(30, now), now),
    failureSegments(s),
    prisma.payment.aggregate({ where: { ...s, createdAt: { gte: daysAgo(7, now) }, deviceVelocity: { gte: 3 } }, _sum: { amount: true }, _count: true }),
    prisma.riskAssessment.count({ where: { decision: "REVIEW", reviewedAt: null, payment: s } }),
    prisma.webhookEvent.count({ where: { endpoint: s, createdAt: { gte: daysAgo(1, now) }, attempts: { every: { httpStatus: { gte: 300 } } } } }),
    prisma.$queryRaw<{ evening: boolean; attempts: bigint; failures: bigint }[]>`
      SELECT EXTRACT(HOUR FROM p."createdAt" AT TIME ZONE 'Asia/Kolkata') BETWEEN 20 AND 22 AS evening,
             COUNT(*) FILTER (WHERE ${FINAL}) AS attempts, COUNT(*) FILTER (WHERE p.status = 'FAILED' AND p."failureReason" NOT LIKE 'Blocked%') AS failures
      FROM "Payment" p WHERE ${base(s)} AND p."methodType" = 'CARD' AND p."createdAt" >= ${daysAgo(30, now)} GROUP BY 1`,
  ]);

  for (const x of (seg.segments ?? []).filter((x) => x.anomalous).slice(0, 2)) {
    out.push({
      id: `seg-${x.key}`, severity: x.lift && x.lift > 3 ? "CRITICAL" : "WARNING",
      title: `${x.label} failures are ${x.lift ? `${x.lift.toFixed(1)}×` : "far above"} normal`,
      detail: `${x.current_failures} of ${x.current_attempts} attempts failed in the last 24 hours (${pct(x.current_rate)}) against ${pct(x.baseline_rate)} in its own previous 14 days.`,
      source: "binomial test · ML", intent: "failures_today", href: `/dashboard/transactions?status=FAILED&method=${x.key.split(":")[0]}`,
    });
  }

  const upi = thisWeek.find((m) => m.method === "UPI");
  const upiPrev = lastWeek.find((m) => m.method === "UPI");
  if (upi && upiPrev) {
    const d = upi.success_rate - upiPrev.success_rate;
    out.push({
      id: "upi-wow", severity: d >= 0.001 ? "SUCCESS" : d <= -0.005 ? "WARNING" : "INFO",
      title: `UPI success rate ${d >= 0 ? "rose" : "fell"} ${Math.abs(d * 100).toFixed(2)} pp this week`,
      detail: `${pct(upi.success_rate, 2)} this week against ${pct(upiPrev.success_rate, 2)} the week before, across ${upi.payments.toLocaleString("en-IN")} payments.`,
      source: "SQL", intent: "best_method",
    });
  }

  const ev = cardHours.find((c) => c.evening);
  const rest = cardHours.find((c) => !c.evening);
  if (ev && rest && Number(ev.attempts) > 50) {
    const evRate = Number(ev.failures) / Number(ev.attempts);
    const restRate = Number(rest.failures) / Math.max(Number(rest.attempts), 1);
    const failShare = Number(ev.failures) / Math.max(Number(ev.failures) + Number(rest.failures), 1);
    const attemptShare = Number(ev.attempts) / Math.max(Number(ev.attempts) + Number(rest.attempts), 1);
    if (evRate > restRate * 1.4) {
      out.push({
        id: "card-evening", severity: "WARNING", title: "Card failures are concentrated between 8 PM and 11 PM",
        detail: `${pct(failShare, 0)} of card failures land in those hours, which carry only ${pct(attemptShare, 0)} of card attempts (${pct(evRate)} vs ${pct(restRate)} failing).`,
        source: "SQL · 30 days", intent: "best_method", href: "/dashboard/analytics",
      });
    }
  }

  if (velocity._count > 0) {
    out.push({
      id: "velocity", severity: "WARNING", title: `${inr(velocity._sum.amount ?? 0)} in transactions were flagged for unusual velocity`,
      detail: `${velocity._count} payments this week came from devices making three or more payments within an hour.`,
      source: "risk features", intent: "unusual_patterns", href: "/dashboard/risk",
    });
  }

  const best = [...month].filter((m) => m.payments > 50).sort((a, b) => b.success_rate - a.success_rate)[0];
  if (best) {
    out.push({
      id: "best-method", severity: "SUCCESS", title: `Your highest-performing payment method is ${METHOD_NAME[best.method]}`,
      detail: `${pct(best.success_rate, 2)} success at a median ${best.latency_p50} ms over the last 30 days.`, source: "SQL · 30 days", intent: "best_method",
    });
  }

  if (pending > 0) {
    out.push({ id: "reviews", severity: pending > 10 ? "WARNING" : "INFO", title: `${pending} held payment${pending === 1 ? "" : "s"} awaiting review`, detail: "Each was captured but scored high enough to need a person's decision before fulfilment.", source: "risk engine", intent: "highest_risk", href: "/dashboard/risk" });
  }
  if (hooks > 0) {
    out.push({ id: "webhooks", severity: "WARNING", title: `${hooks} webhook${hooks === 1 ? "" : "s"} failed every delivery attempt in the last day`, detail: "Your endpoint never acknowledged them. Replay them from the webhook inspector once it is healthy.", source: "webhook log", href: "/dashboard/developers/webhooks" });
  }

  const history = await dailyVolume(s, 365);
  if (history.length >= 42) {
    const f = await mlPost<{ total: { forecast: number; lo: number; hi: number }; previous_total: number }>("/v1/forecast", { history, horizon: 30 }, 6000);
    if (f) {
      out.push({
        id: "forecast", severity: "INFO", title: `About ${inr(f.total.forecast)} expected in the next 30 days`,
        detail: `80% interval ${inr(f.total.lo)} – ${inr(f.total.hi)}; the last 30 days processed ${inr(f.previous_total)}.`, source: "forecast · ML", intent: "forecast",
      });
    }
  }

  const order: Severity[] = ["CRITICAL", "WARNING", "SUCCESS", "INFO"];
  out.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
  cache.set(key, { at: Date.now(), items: out });
  return out;
}
