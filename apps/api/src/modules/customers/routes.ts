import { Router } from "express";
import { z } from "zod";
import { notFound } from "../../lib/errors.ts";
import { afterCursor, decodeCursor, page, pageQuery } from "../../lib/pagination.ts";
import { prisma } from "../../lib/prisma.ts";
import { requirePermission, scope } from "../../middleware/auth.ts";
import { input, validate } from "../../middleware/validate.ts";
import { segmentCustomers } from "../intelligence/segments.ts";

export const customerRoutes = Router();
customerRoutes.use(requirePermission("customers:read"));

const listQuery = z.object({ ...pageQuery, q: z.string().trim().max(80).optional() });

customerRoutes.get("/", validate("query", listQuery), async (req, res) => {
  const q = input<z.infer<typeof listQuery>>(res, "query");
  const where = {
    ...scope(req),
    ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" as const } }, { email: { contains: q.q, mode: "insensitive" as const } }, { id: { startsWith: q.q, mode: "insensitive" as const } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.customer.findMany({ where: { AND: [where, afterCursor(decodeCursor(q.cursor))] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: q.limit + 1 }),
    prisma.customer.count({ where }),
  ]);
  const p = page(rows, q.limit);
  // Spend per customer on this page, in one grouped query rather than N.
  const spend = await prisma.payment.groupBy({
    by: ["customerId"], where: { ...scope(req), customerId: { in: p.data.map((c) => c.id) }, status: { in: ["CAPTURED", "REFUNDED"] } },
    _sum: { amount: true }, _count: true,
  });
  const byId = new Map(spend.map((s) => [s.customerId, s]));
  res.json({
    data: p.data.map((c) => ({ ...c, total_spend: byId.get(c.id)?._sum.amount ?? 0, payments: byId.get(c.id)?._count ?? 0 })),
    meta: { next_cursor: p.next_cursor, total },
  });
});

/** Customer 360: profile, money, risk, and every touchpoint in one response. */
customerRoutes.get("/:id", async (req, res) => {
  const s = scope(req);
  const id = String(req.params.id);
  const customer = await prisma.customer.findFirst({ where: { ...s, id }, include: { methods: true } });
  if (!customer) throw notFound("Customer");
  const [payments, invoices, subscriptions, refunds, links] = await Promise.all([
    prisma.payment.findMany({ where: { ...s, customerId: id }, orderBy: { createdAt: "desc" }, take: 200, include: { risk: { select: { score: true, level: true } } } }),
    prisma.invoice.findMany({ where: { ...s, customerId: id }, orderBy: { issuedAt: "desc" } }),
    prisma.subscription.findMany({ where: { ...s, customerId: id }, include: { plan: true } }),
    prisma.refund.findMany({ where: { payment: { ...s, customerId: id } }, orderBy: { createdAt: "desc" } }),
    prisma.paymentLink.findMany({ where: { ...s, customerId: id }, orderBy: { createdAt: "desc" } }),
  ]);
  const captured = payments.filter((p) => p.status === "CAPTURED" || p.status === "REFUNDED");
  const spend = captured.reduce((a, p) => a + p.amount, 0);
  const refunded = refunds.filter((r) => r.status === "PROCESSED").reduce((a, r) => a + r.amount, 0);
  const tenureDays = Math.max(1, (Date.now() - customer.createdAt.getTime()) / 86_400_000);
  const maxRisk = payments.reduce((m, p) => Math.max(m, p.risk?.score ?? 0), 0);
  const [segment] = await segmentCustomers(s, [id]);
  res.json({
    data: {
      customer,
      metrics: {
        total_spend: spend,
        net_spend: spend - refunded,
        payments: payments.length,
        successful: captured.length,
        average_order_value: captured.length ? Math.round(spend / captured.length) : 0,
        // Projected 3-year value at this customer's observed monthly run rate.
        lifetime_value: Math.round(((spend - refunded) / tenureDays) * 365 * 3),
        risk_score: maxRisk,
        first_payment_at: payments.at(-1)?.createdAt ?? null,
        last_payment_at: payments[0]?.createdAt ?? null,
      },
      segment: segment ?? null,
      payments, invoices, subscriptions, refunds, links,
    },
  });
});
