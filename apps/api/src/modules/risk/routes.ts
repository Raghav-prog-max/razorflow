import { Router } from "express";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.ts";
import { FEATURE_LABELS, FEATURE_NAMES } from "../../domain/risk-features.ts";
import { RULES_VERSION } from "../../domain/risk-rules.ts";
import { conflict, notFound } from "../../lib/errors.ts";
import { prisma } from "../../lib/prisma.ts";
import { requirePermission, scope } from "../../middleware/auth.ts";
import { input, validate } from "../../middleware/validate.ts";
import { mlGet } from "../../ml/client.ts";
import { audit } from "../security/audit.ts";

export const riskRoutes = Router();
riskRoutes.use(requirePermission("risk:read"));

riskRoutes.get("/overview", async (req, res) => {
  const s = scope(req);
  const since = new Date(Date.now() - 30 * 86_400_000);
  const base = Prisma.sql`p."merchantId" = ${s.merchantId} AND p.environment = ${s.environment}::"Environment"`;
  const [decisions, avg, pendingReview, chargebacks, flaggedValue, daily, histogram, reasons] = await Promise.all([
    prisma.riskAssessment.groupBy({ by: ["decision"], where: { payment: s, createdAt: { gte: since } }, _count: true }),
    prisma.riskAssessment.aggregate({ where: { payment: s, createdAt: { gte: since } }, _avg: { score: true } }),
    prisma.riskAssessment.count({ where: { payment: s, decision: "REVIEW", reviewedAt: null } }),
    prisma.payment.aggregate({ where: { ...s, chargebackAt: { gte: since } }, _count: true, _sum: { amount: true } }),
    prisma.payment.aggregate({ where: { ...s, createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) }, deviceVelocity: { gte: 3 } }, _sum: { amount: true }, _count: true }),
    prisma.$queryRaw<{ day: Date; blocked: bigint; review: bigint; chargebacks: bigint }[]>`
      SELECT d.day,
        COUNT(r.id) FILTER (WHERE r.decision = 'BLOCK') AS blocked,
        COUNT(r.id) FILTER (WHERE r.decision = 'REVIEW') AS review,
        (SELECT COUNT(*) FROM "Payment" c WHERE c."merchantId" = ${s.merchantId} AND c.environment = ${s.environment}::"Environment"
           AND date_trunc('day', c."chargebackAt" AT TIME ZONE 'Asia/Kolkata') = d.day) AS chargebacks
      FROM generate_series(date_trunc('day', (now() - interval '29 days') AT TIME ZONE 'Asia/Kolkata'), date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata'), interval '1 day') AS d(day)
      LEFT JOIN "Payment" p ON ${base} AND date_trunc('day', p."createdAt" AT TIME ZONE 'Asia/Kolkata') = d.day
      LEFT JOIN "RiskAssessment" r ON r."paymentId" = p.id
      GROUP BY d.day ORDER BY d.day`,
    prisma.$queryRaw<{ band: number; n: bigint }[]>`
      SELECT LEAST(r.score / 10, 9)::int AS band, COUNT(*) AS n FROM "RiskAssessment" r JOIN "Payment" p ON p.id = r."paymentId"
      WHERE ${base} AND r."createdAt" >= ${since} GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<{ feature: string; n: bigint }[]>`
      SELECT reason->>'feature' AS feature, COUNT(*) AS n
      FROM "RiskAssessment" r JOIN "Payment" p ON p.id = r."paymentId", jsonb_array_elements(r.reasons) AS reason
      WHERE ${base} AND r."createdAt" >= ${since} AND r.decision <> 'APPROVE' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
  ]);
  const count = (d: string) => decisions.find((x) => x.decision === d)?._count ?? 0;
  res.json({
    data: {
      average_score: Math.round((avg._avg.score ?? 0) * 10) / 10,
      assessed_30d: decisions.reduce((a, d) => a + d._count, 0),
      fraud_attempts_30d: count("BLOCK") + count("REVIEW"),
      blocked_30d: count("BLOCK"),
      manual_reviews_pending: pendingReview,
      chargebacks_30d: chargebacks._count,
      chargeback_amount_30d: chargebacks._sum.amount ?? 0,
      velocity_flagged_7d: { payments: flaggedValue._count, amount: flaggedValue._sum.amount ?? 0 },
      daily: daily.map((d) => ({ day: d.day.toISOString().slice(0, 10), blocked: Number(d.blocked), review: Number(d.review), chargebacks: Number(d.chargebacks) })),
      histogram: Array.from({ length: 10 }, (_, i) => Number(histogram.find((h) => h.band === i)?.n ?? 0)),
      top_reasons: reasons.map((r) => ({ feature: r.feature, label: FEATURE_LABELS[r.feature as keyof typeof FEATURE_LABELS] ?? r.feature, count: Number(r.n) })),
    },
  });
});

const queueQuery = z.object({ state: z.enum(["pending", "reviewed", "blocked"]).default("pending"), limit: z.coerce.number().int().min(1).max(100).default(30) });

riskRoutes.get("/queue", validate("query", queueQuery), async (req, res) => {
  const q = input<z.infer<typeof queueQuery>>(res, "query");
  const s = scope(req);
  const where = q.state === "blocked" ? { decision: "BLOCK" as const } : q.state === "pending" ? { decision: "REVIEW" as const, reviewedAt: null } : { decision: "REVIEW" as const, reviewedAt: { not: null } };
  const rows = await prisma.riskAssessment.findMany({
    where: { ...where, payment: s }, orderBy: [{ score: "desc" }, { createdAt: "desc" }], take: q.limit,
    include: { payment: { select: { id: true, amount: true, methodType: true, status: true, createdAt: true, city: true, ipCity: true, ipCountry: true, deviceId: true, deviceVelocity: true, newDevice: true, customer: { select: { id: true, name: true, createdAt: true } } } } },
  });
  res.json({ data: rows });
});

const reviewBody = z.object({ outcome: z.enum(["approve", "refund"]), note: z.string().max(280).optional() });

/** A reviewer's decision on a held payment. "refund" returns the money before a chargeback can. */
riskRoutes.post("/reviews/:paymentId", requirePermission("risk:review"), validate("body", reviewBody), async (req, res) => {
  const s = scope(req);
  const id = String(req.params.paymentId);
  const { outcome } = input<z.infer<typeof reviewBody>>(res, "body");
  const r = await prisma.riskAssessment.findFirst({ where: { paymentId: id, payment: s } });
  if (!r) throw notFound("Risk assessment");
  if (r.decision !== "REVIEW") throw conflict("Only payments held for review can be reviewed.");
  if (r.reviewedAt) throw conflict(`Already reviewed by ${r.reviewedBy}.`);
  await prisma.riskAssessment.update({ where: { id: r.id }, data: { reviewedAt: new Date(), reviewedBy: req.auth!.name } });
  await audit(s.merchantId, req.auth!.userId, `risk.review_${outcome}`, id, req.ip ?? "");
  res.json({ data: { payment_id: id, outcome, reviewed_by: req.auth!.name, refund_required: outcome === "refund" } });
});

/** The model card: what the ML service reports about itself, beside the rules it replaced. */
riskRoutes.get("/model", async (_req, res) => {
  const card = await mlGet<Record<string, unknown>>("/v1/models");
  res.json({
    data: {
      online: Boolean(card), card, fallback: RULES_VERSION,
      features: FEATURE_NAMES.map((f) => ({ name: f, label: FEATURE_LABELS[f] })),
    },
  });
});
