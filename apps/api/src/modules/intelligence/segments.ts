import { prisma } from "../../lib/prisma.ts";
import { mlPost } from "../../ml/client.ts";

type Scope = { merchantId: string; environment: "TEST" | "LIVE" };

interface SegmentResult {
  assignments: { id: string; segment: string }[];
  segments: { name: string; customers: number; median_recency_days: number; median_frequency: number; median_monetary: number; total_monetary: number }[];
}

const cache = new Map<string, { at: number; byId: Map<string, string>; result: SegmentResult }>();
const TTL = 10 * 60_000;

/** RFM per customer from the book, clustered by the ML service; cached for ten minutes. */
export async function segmentation(s: Scope) {
  const key = `${s.merchantId}:${s.environment}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit;
  const rows = await prisma.$queryRaw<{ id: string; recency: number; frequency: bigint; monetary: bigint }[]>`
    SELECT p."customerId" AS id, EXTRACT(EPOCH FROM now() - MAX(p."createdAt")) / 86400 AS recency,
           COUNT(*) AS frequency, SUM(p.amount) AS monetary
    FROM "Payment" p
    WHERE p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment" AND p.status IN ('CAPTURED','REFUNDED')
      AND p."invoiceId" IS NULL AND p."subscriptionId" IS NULL
    GROUP BY 1`;
  const result = await mlPost<SegmentResult>("/v1/segments", {
    customers: rows.map((r) => ({ id: r.id, recency_days: Number(r.recency), frequency: Number(r.frequency), monetary: Number(r.monetary) })),
  }, 15_000);
  if (!result) return null;
  const entry = { at: Date.now(), byId: new Map(result.assignments.map((a) => [a.id, a.segment])), result };
  cache.set(key, entry);
  return entry;
}

export async function segmentCustomers(s: Scope, ids: string[]) {
  const seg = await segmentation(s);
  return ids.map((id) => seg?.byId.get(id) ?? null);
}
