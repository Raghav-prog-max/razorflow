import { Prisma } from "../../generated/prisma/client.ts";
import { prisma } from "../../lib/prisma.ts";

type Scope = { merchantId: string; environment: "TEST" | "LIVE" };
export type Range = "24h" | "7d" | "30d" | "90d" | "1y";

const RANGE: Record<Range, { ms: number; bucket: "hour" | "day" | "week" }> = {
  "24h": { ms: 86_400_000, bucket: "hour" },
  "7d": { ms: 7 * 86_400_000, bucket: "day" },
  "30d": { ms: 30 * 86_400_000, bucket: "day" },
  "90d": { ms: 90 * 86_400_000, bucket: "day" },
  "1y": { ms: 365 * 86_400_000, bucket: "week" },
};

/** Captured-or-later payments count as volume; refunds are reported separately. */
const SUCCESS = Prisma.sql`p.status IN ('CAPTURED','REFUNDED')`;
const FINAL = Prisma.sql`p.status IN ('CAPTURED','REFUNDED','FAILED')`;

export function window(range: Range, now = new Date()) {
  const { ms, bucket } = RANGE[range];
  return { from: new Date(now.getTime() - ms), to: now, prevFrom: new Date(now.getTime() - 2 * ms), bucket };
}

interface KpiRow { volume: bigint | null; captured: bigint; failed: bigint; final: bigint; fees: bigint | null; p50: number | null; p95: number | null; customers: bigint }

async function kpis(s: Scope, from: Date, to: Date) {
  const [k] = await prisma.$queryRaw<KpiRow[]>`
    SELECT SUM(p.amount) FILTER (WHERE ${SUCCESS}) AS volume,
           COUNT(*) FILTER (WHERE ${SUCCESS}) AS captured,
           COUNT(*) FILTER (WHERE p.status = 'FAILED') AS failed,
           COUNT(*) FILTER (WHERE ${FINAL}) AS final,
           SUM(p.fee + p.tax) FILTER (WHERE ${SUCCESS}) AS fees,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY p."latencyMs") AS p50,
           percentile_cont(0.95) WITHIN GROUP (ORDER BY p."latencyMs") AS p95,
           COUNT(DISTINCT p."customerId") AS customers
    FROM "Payment" p
    WHERE p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment"
      AND p."createdAt" >= ${from} AND p."createdAt" < ${to}`;
  const [refunds] = await prisma.$queryRaw<{ amount: bigint | null; n: bigint }[]>`
    SELECT SUM(r.amount) AS amount, COUNT(*) AS n FROM "Refund" r JOIN "Payment" p ON p.id = r."paymentId"
    WHERE p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment"
      AND r."createdAt" >= ${from} AND r."createdAt" < ${to} AND r.status = 'PROCESSED'`;
  const [cb] = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*) AS n FROM "Payment" p WHERE p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment"
      AND p."chargebackAt" >= ${from} AND p."chargebackAt" < ${to}`;
  const [orders] = await prisma.$queryRaw<{ total: bigint; paid: bigint }[]>`
    SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE o.status = 'PAID') AS paid FROM "Order" o
    WHERE o."merchantId" = ${s.merchantId} AND o.environment = ${s.environment}::"Environment" AND o."createdAt" >= ${from} AND o."createdAt" < ${to}`;
  const volume = Number(k?.volume ?? 0);
  const captured = Number(k?.captured ?? 0);
  const final = Number(k?.final ?? 0);
  const refunded = Number(refunds?.amount ?? 0);
  return {
    volume,
    payments: captured,
    success_rate: final ? captured / final : 0,
    failure_rate: final ? Number(k?.failed ?? 0) / final : 0,
    net_settlements: volume - Number(k?.fees ?? 0) - refunded,
    fees: Number(k?.fees ?? 0),
    average_transaction: captured ? Math.round(volume / captured) : 0,
    latency_p50: Math.round(k?.p50 ?? 0),
    latency_p95: Math.round(k?.p95 ?? 0),
    customers: Number(k?.customers ?? 0),
    refund_rate: volume ? refunded / volume : 0,
    refunds: refunded,
    chargebacks: Number(cb?.n ?? 0),
    chargeback_rate: captured ? Number(cb?.n ?? 0) / captured : 0,
    conversion_rate: Number(orders?.total ?? 0) ? Number(orders!.paid) / Number(orders!.total) : 0,
  };
}

interface SeriesRow { bucket: Date; volume: bigint | null; captured: bigint; failed: bigint }

async function series(s: Scope, from: Date, to: Date, bucket: "hour" | "day" | "week") {
  const trunc = Prisma.raw(`'${bucket}'`);
  // Buckets in IST: an Indian merchant's "day" starts at midnight in Mumbai, not in UTC.
  const rows = await prisma.$queryRaw<SeriesRow[]>`
    SELECT date_trunc(${trunc}, p."createdAt" AT TIME ZONE 'Asia/Kolkata') AS bucket,
           SUM(p.amount) FILTER (WHERE ${SUCCESS}) AS volume,
           COUNT(*) FILTER (WHERE ${SUCCESS}) AS captured,
           COUNT(*) FILTER (WHERE p.status = 'FAILED') AS failed
    FROM "Payment" p
    WHERE p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment"
      AND p."createdAt" >= ${from} AND p."createdAt" < ${to}
    GROUP BY 1 ORDER BY 1`;
  return rows.map((r) => ({ t: r.bucket.toISOString().slice(0, bucket === "hour" ? 13 : 10), volume: Number(r.volume ?? 0), captured: Number(r.captured), failed: Number(r.failed) }));
}

export async function overview(s: Scope, range: Range) {
  const w = window(range);
  const [current, previous, points, prevPoints, methods, geo, settlements] = await Promise.all([
    kpis(s, w.from, w.to),
    kpis(s, w.prevFrom, w.from),
    series(s, w.from, w.to, w.bucket),
    series(s, w.prevFrom, w.from, w.bucket),
    methodBreakdown(s, w.from, w.to),
    prisma.$queryRaw<{ state: string; volume: bigint; n: bigint }[]>`
      SELECT p.state, SUM(p.amount) AS volume, COUNT(*) AS n FROM "Payment" p
      WHERE p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment"
        AND p."createdAt" >= ${w.from} AND ${SUCCESS}
      GROUP BY 1 ORDER BY 2 DESC`,
    prisma.$queryRaw<{ id: string; at: Date; amount: bigint; n: bigint }[]>`
      SELECT p."settlementId" AS id, MIN(p."settledAt") AS at, SUM(p.amount - p.fee - p.tax) AS amount, COUNT(*) AS n
      FROM "Payment" p WHERE p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment" AND p."settlementId" IS NOT NULL
        AND p."settledAt" >= ${new Date(Date.now() - 21 * 86_400_000)}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 14`,
  ]);
  // Captured but not yet settled: what the next T+2 batches will pay.
  const [pending] = await prisma.$queryRaw<{ amount: bigint | null; n: bigint }[]>`
    SELECT SUM(p.amount - p.fee - p.tax) AS amount, COUNT(*) AS n FROM "Payment" p
    WHERE p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment" AND p.status = 'CAPTURED' AND p."settledAt" IS NULL`;
  return {
    range, bucket: w.bucket, current, previous, series: points, previous_series: prevPoints, methods,
    geography: geo.map((g) => ({ state: g.state, volume: Number(g.volume), payments: Number(g.n) })),
    settlements: settlements.map((x) => ({ id: x.id, at: x.at, amount: Number(x.amount), payments: Number(x.n) })),
    pending_settlement: { amount: Number(pending?.amount ?? 0), payments: Number(pending?.n ?? 0) },
  };
}

export async function methodBreakdown(s: Scope, from: Date, to: Date) {
  const rows = await prisma.$queryRaw<{ method: string; volume: bigint | null; captured: bigint; final: bigint; p50: number | null }[]>`
    SELECT p."methodType" AS method, SUM(p.amount) FILTER (WHERE ${SUCCESS}) AS volume,
           COUNT(*) FILTER (WHERE ${SUCCESS}) AS captured, COUNT(*) FILTER (WHERE ${FINAL}) AS final,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY p."latencyMs") AS p50
    FROM "Payment" p WHERE p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment"
      AND p."createdAt" >= ${from} AND p."createdAt" < ${to}
    GROUP BY 1 ORDER BY 2 DESC NULLS LAST`;
  return rows.map((r) => ({
    method: r.method, volume: Number(r.volume ?? 0), payments: Number(r.captured),
    success_rate: Number(r.final) ? Number(r.captured) / Number(r.final) : 0, latency_p50: Math.round(r.p50 ?? 0),
  }));
}

/** The analytics page: deeper cuts than the overview, with the previous period for comparison. */
export async function deep(s: Scope, range: Range) {
  const w = window(range);
  const base = Prisma.sql`p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment"`;
  const [current, previous, reasons, hourly, distribution, cohorts, methodsPrev, methodsNow, points, prevPoints] = await Promise.all([
    kpis(s, w.from, w.to),
    kpis(s, w.prevFrom, w.from),
    prisma.$queryRaw<{ reason: string; method: string; n: bigint }[]>`
      SELECT COALESCE(p."failureReason", 'Unknown') AS reason, p."methodType" AS method, COUNT(*) AS n FROM "Payment" p
      WHERE ${base} AND p.status = 'FAILED' AND p."createdAt" >= ${w.from} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 14`,
    prisma.$queryRaw<{ hour: number; method: string; captured: bigint; final: bigint }[]>`
      SELECT EXTRACT(HOUR FROM p."createdAt" AT TIME ZONE 'Asia/Kolkata')::int AS hour, p."methodType" AS method,
             COUNT(*) FILTER (WHERE ${SUCCESS}) AS captured, COUNT(*) FILTER (WHERE ${FINAL}) AS final
      FROM "Payment" p WHERE ${base} AND p."createdAt" >= ${w.from} GROUP BY 1, 2`,
    prisma.$queryRaw<{ bucket: string; n: bigint; volume: bigint }[]>`
      SELECT CASE WHEN p.amount < 100000 THEN '< ₹1K' WHEN p.amount < 250000 THEN '₹1K–2.5K' WHEN p.amount < 500000 THEN '₹2.5K–5K'
                  WHEN p.amount < 1000000 THEN '₹5K–10K' WHEN p.amount < 2500000 THEN '₹10K–25K' WHEN p.amount < 10000000 THEN '₹25K–1L' ELSE '≥ ₹1L' END AS bucket,
             COUNT(*) AS n, SUM(p.amount) AS volume
      FROM "Payment" p WHERE ${base} AND ${SUCCESS} AND p."createdAt" >= ${w.from} GROUP BY 1`,
    // Monthly acquisition cohorts: share of each cohort that paid again in later months.
    prisma.$queryRaw<{ cohort: Date; month: number; customers: bigint }[]>`
      WITH firsts AS (
        SELECT p."customerId", date_trunc('month', MIN(p."createdAt") AT TIME ZONE 'Asia/Kolkata') AS cohort
        FROM "Payment" p WHERE ${base} AND ${SUCCESS} GROUP BY 1
      ), activity AS (
        SELECT DISTINCT p."customerId", date_trunc('month', p."createdAt" AT TIME ZONE 'Asia/Kolkata') AS m
        FROM "Payment" p WHERE ${base} AND ${SUCCESS}
      )
      SELECT f.cohort, (EXTRACT(YEAR FROM age(a.m, f.cohort)) * 12 + EXTRACT(MONTH FROM age(a.m, f.cohort)))::int AS month, COUNT(*) AS customers
      FROM firsts f JOIN activity a USING ("customerId")
      WHERE f.cohort >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - interval '6 months'
      GROUP BY 1, 2 ORDER BY 1, 2`,
    methodBreakdown(s, w.prevFrom, w.from),
    methodBreakdown(s, w.from, w.to),
    series(s, w.from, w.to, w.bucket),
    series(s, w.prevFrom, w.from, w.bucket),
  ]);
  const cohortMap = new Map<string, { cohort: string; size: number; retention: number[] }>();
  for (const c of cohorts) {
    const key = c.cohort.toISOString().slice(0, 7);
    const entry = cohortMap.get(key) ?? { cohort: key, size: 0, retention: [] };
    if (c.month === 0) entry.size = Number(c.customers);
    entry.retention[c.month] = Number(c.customers);
    cohortMap.set(key, entry);
  }
  const order = ["< ₹1K", "₹1K–2.5K", "₹2.5K–5K", "₹5K–10K", "₹10K–25K", "₹25K–1L", "≥ ₹1L"];
  return {
    range, bucket: w.bucket, current, previous, series: points, previous_series: prevPoints,
    methods: methodsNow.map((m) => ({ ...m, previous: methodsPrev.find((p) => p.method === m.method) ?? null })),
    failure_reasons: reasons.map((r) => ({ reason: r.reason, method: r.method, count: Number(r.n) })),
    hourly: hourly.map((h) => ({ hour: h.hour, method: h.method, success_rate: Number(h.final) ? Number(h.captured) / Number(h.final) : 0, payments: Number(h.final) })),
    distribution: order.map((b) => {
      const d = distribution.find((x) => x.bucket === b);
      return { bucket: b, payments: Number(d?.n ?? 0), volume: Number(d?.volume ?? 0) };
    }),
    cohorts: [...cohortMap.values()].map((c) => ({ ...c, retention: Array.from({ length: c.retention.length }, (_, i) => (c.size ? (c.retention[i] ?? 0) / c.size : 0)) })),
  };
}
