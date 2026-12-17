import { Prisma } from "../../generated/prisma/client.ts";
import { prisma } from "../../lib/prisma.ts";
import { mlPost } from "../../ml/client.ts";

export type Scope = { merchantId: string; environment: "TEST" | "LIVE" };

const IST = 330 * 60_000;
const DAY = 86_400_000;

/** UTC instant of today's midnight in India. */
export function istToday(now = new Date()): Date {
  const d = new Date(now.getTime() + IST);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST);
}
export const daysAgo = (n: number, from = istToday()) => new Date(from.getTime() - n * DAY);

export const base = (s: Scope) => Prisma.sql`p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment"`;
export const SUCCESS = Prisma.sql`p.status IN ('CAPTURED','REFUNDED')`;
export const FINAL = Prisma.sql`p.status IN ('CAPTURED','REFUNDED','FAILED')`;

export function inr(paise: number): string {
  const r = paise / 100;
  if (Math.abs(r) >= 1e7) return `₹${(r / 1e7).toFixed(2)} Cr`;
  if (Math.abs(r) >= 1e5) return `₹${(r / 1e5).toFixed(2)}L`;
  return `₹${Math.round(r).toLocaleString("en-IN")}`;
}
export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
export const pp = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)} pp`;

export interface SegmentResult {
  key: string;
  label: string;
  baseline_rate: number;
  current_rate: number;
  current_attempts: number;
  current_failures: number;
  expected_failures: number;
  excess_failures: number;
  lift: number | null;
  p_value: number;
  anomalous: boolean;
}

/**
 * The last 24 hours' failures per method × bank against each segment's previous 14 days,
 * tested by the ML service. `null` segments when the service is down.
 */
export async function failureSegments(s: Scope) {
  // A rolling 24 hours, not "today": at 3 AM, today has barely begun.
  const today = new Date(Date.now() - DAY);
  const rows = await prisma.$queryRaw<{ method: string; bank: string; today: boolean; attempts: bigint; failures: bigint }[]>`
    SELECT p."methodType" AS method, p.bank, (p."createdAt" >= ${today}) AS today,
           COUNT(*) FILTER (WHERE ${FINAL}) AS attempts, COUNT(*) FILTER (WHERE p.status = 'FAILED' AND p."failureReason" NOT LIKE 'Blocked%') AS failures
    FROM "Payment" p WHERE ${base(s)} AND p."createdAt" >= ${daysAgo(14, today)}
    GROUP BY 1, 2, 3`;
  const segs = new Map<string, { key: string; label: string; baseline_attempts: number; baseline_failures: number; current_attempts: number; current_failures: number }>();
  let t = { a: 0, f: 0 };
  let b = { a: 0, f: 0 };
  for (const r of rows) {
    const key = `${r.method}:${r.bank}`;
    const seg = segs.get(key) ?? { key, label: `${r.method === "NETBANKING" ? "Netbanking" : r.method === "UPI" ? "UPI" : r.method[0] + r.method.slice(1).toLowerCase()} · ${r.bank}`, baseline_attempts: 0, baseline_failures: 0, current_attempts: 0, current_failures: 0 };
    if (r.today) {
      seg.current_attempts += Number(r.attempts);
      seg.current_failures += Number(r.failures);
      t = { a: t.a + Number(r.attempts), f: t.f + Number(r.failures) };
    } else {
      seg.baseline_attempts += Number(r.attempts);
      seg.baseline_failures += Number(r.failures);
      b = { a: b.a + Number(r.attempts), f: b.f + Number(r.failures) };
    }
    segs.set(key, seg);
  }
  const tested = await mlPost<{ segments: SegmentResult[] }>("/v1/anomalies/segments", { segments: [...segs.values()].filter((x) => x.current_attempts > 0) });
  return {
    today_rate: t.a ? t.f / t.a : 0,
    baseline_rate: b.a ? b.f / b.a : 0,
    today_attempts: t.a,
    today_failures: t.f,
    segments: tested?.segments ?? null,
  };
}

/** Daily captured volume, oldest first, with empty days filled in. */
export async function dailyVolume(s: Scope, days: number) {
  const rows = await prisma.$queryRaw<{ day: Date; volume: bigint | null }[]>`
    SELECT d.day, SUM(p.amount) FILTER (WHERE ${SUCCESS}) AS volume
    FROM generate_series(date_trunc('day', (now() - make_interval(days => ${days})) AT TIME ZONE 'Asia/Kolkata'),
                         date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') - interval '1 day', interval '1 day') AS d(day)
    LEFT JOIN "Payment" p ON ${base(s)} AND date_trunc('day', p."createdAt" AT TIME ZONE 'Asia/Kolkata') = d.day
    GROUP BY d.day ORDER BY d.day`;
  return rows.map((r) => ({ date: r.day.toISOString().slice(0, 10), volume: Number(r.volume ?? 0) }));
}

export async function paymentRows(ids: string[]) {
  const rows = await prisma.payment.findMany({
    where: { id: { in: ids } },
    select: { id: true, amount: true, status: true, methodType: true, createdAt: true, customer: { select: { name: true } }, risk: { select: { score: true } } },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    return r ? [{ id: r.id, amount: r.amount, status: r.status, method: r.methodType, customer: r.customer.name, at: r.createdAt.toISOString(), score: r.risk?.score }] : [];
  });
}
