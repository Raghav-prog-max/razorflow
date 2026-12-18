import { Router } from "express";
import { z } from "zod";
import { Rng, makeId } from "../../domain/rng.ts";
import { badRequest, conflict, notFound } from "../../lib/errors.ts";
import { afterCursor, decodeCursor, page, pageQuery } from "../../lib/pagination.ts";
import { prisma } from "../../lib/prisma.ts";
import { requirePermission, scope } from "../../middleware/auth.ts";
import { input, validate } from "../../middleware/validate.ts";
import { audit } from "../security/audit.ts";

export const billingRoutes = Router();
const rng = new Rng((Date.now() ^ 0x11ee) >>> 0);
const LINK_ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/* ---------------------------------------------------------------- links */

const linkQuery = z.object({ ...pageQuery, status: z.enum(["ACTIVE", "PAID", "EXPIRED", "CANCELLED"]).optional() });

billingRoutes.get("/links", requirePermission("payments:read"), validate("query", linkQuery), async (req, res) => {
  const q = input<z.infer<typeof linkQuery>>(res, "query");
  const where = { ...scope(req), ...(q.status ? { status: q.status } : {}) };
  const [rows, total, counts] = await Promise.all([
    prisma.paymentLink.findMany({
      where: { AND: [where, afterCursor(decodeCursor(q.cursor))] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: q.limit + 1,
      include: { customer: { select: { id: true, name: true } }, payments: { select: { status: true, amount: true } } },
    }),
    prisma.paymentLink.count({ where }),
    prisma.paymentLink.groupBy({ by: ["status"], where: scope(req), _count: true, _sum: { amount: true } }),
  ]);
  const p = page(rows, q.limit);
  res.json({
    data: p.data.map(({ payments, ...l }) => ({ ...l, payment_count: payments.length, paid_count: payments.filter((x) => x.status === "CAPTURED" || x.status === "REFUNDED").length })),
    meta: { next_cursor: p.next_cursor, total, summary: Object.fromEntries(counts.map((c) => [c.status, { count: c._count, amount: c._sum.amount ?? 0 }])) },
  });
});

const createLink = z.object({
  amount: z.number().int().min(100).max(5_00_000_00),
  description: z.string().trim().min(1).max(140),
  customer_id: z.string().max(40).optional(),
  expires_in_days: z.number().int().min(1).max(90).default(7),
});

billingRoutes.post("/links", requirePermission("links:write"), validate("body", createLink), async (req, res) => {
  const b = input<z.infer<typeof createLink>>(res, "body");
  const s = scope(req);
  if (b.customer_id && !(await prisma.customer.findFirst({ where: { ...s, id: b.customer_id } }))) throw badRequest(`No customer ${b.customer_id} in ${s.environment}.`);
  let code = "";
  for (let i = 0; i < 7; i++) code += LINK_ALPHABET[Math.floor(rng.next() * LINK_ALPHABET.length)];
  const now = new Date();
  const link = await prisma.paymentLink.create({
    data: {
      id: makeId("plink", rng, 10), ...s, customerId: b.customer_id ?? null, amount: b.amount, description: b.description,
      shortUrl: `rzf.lk/${code}`, status: "ACTIVE", createdAt: now, expiresAt: new Date(now.getTime() + b.expires_in_days * 86_400_000),
    },
  });
  await audit(s.merchantId, req.auth!.userId, "link.created", link.id, req.ip ?? "");
  res.status(201).json({ data: link });
});

billingRoutes.post("/links/:id/cancel", requirePermission("links:write"), async (req, res) => {
  const s = scope(req);
  const id = String(req.params.id);
  const result = await prisma.paymentLink.updateMany({ where: { ...s, id, status: "ACTIVE" }, data: { status: "CANCELLED" } });
  if (result.count !== 1) {
    const link = await prisma.paymentLink.findFirst({ where: { ...s, id } });
    if (!link) throw notFound("Payment link");
    throw conflict(`Only active links can be deactivated; this one is ${link.status.toLowerCase()}.`);
  }
  await audit(s.merchantId, req.auth!.userId, "link.cancelled", id, req.ip ?? "");
  res.json({ data: await prisma.paymentLink.findUnique({ where: { id } }) });
});

/* ---------------------------------------------------------------- invoices */

const invoiceQuery = z.object({ ...pageQuery, status: z.enum(["DRAFT", "SENT", "VIEWED", "PARTIALLY_PAID", "PAID", "OVERDUE"]).optional() });

billingRoutes.get("/invoices", requirePermission("payments:read"), validate("query", invoiceQuery), async (req, res) => {
  const q = input<z.infer<typeof invoiceQuery>>(res, "query");
  const where = { ...scope(req), ...(q.status ? { status: q.status } : {}) };
  const [rows, total, counts] = await Promise.all([
    prisma.invoice.findMany({
      where: { AND: [where, q.cursor ? { issuedAt: { lt: new Date(decodeCursor(q.cursor)!.t) } } : {}] },
      orderBy: [{ issuedAt: "desc" }], take: q.limit + 1, include: { customer: { select: { id: true, name: true } } },
    }),
    prisma.invoice.count({ where }),
    prisma.invoice.groupBy({ by: ["status"], where: scope(req), _count: true, _sum: { total: true, amountPaid: true } }),
  ]);
  const p = page(rows.map((r) => ({ ...r, createdAt: r.issuedAt })), q.limit);
  res.json({
    data: p.data, meta: { next_cursor: p.next_cursor, total, summary: Object.fromEntries(counts.map((c) => [c.status, { count: c._count, total: c._sum.total ?? 0, paid: c._sum.amountPaid ?? 0 }])) },
  });
});

billingRoutes.get("/invoices/:id", requirePermission("payments:read"), async (req, res) => {
  const inv = await prisma.invoice.findFirst({
    where: { ...scope(req), id: String(req.params.id) },
    include: { customer: true, items: true, payments: { select: { id: true, amount: true, status: true, createdAt: true, methodType: true } }, merchant: true },
  });
  if (!inv) throw notFound("Invoice");
  res.json({ data: inv });
});

const createInvoice = z.object({
  customer_id: z.string().max(40),
  items: z.array(z.object({ name: z.string().trim().min(1).max(120), hsn: z.string().regex(/^\d{4,8}$/, "HSN is 4–8 digits."), quantity: z.number().int().min(1).max(100_000), unit_price: z.number().int().min(100) })).min(1).max(50),
  discount: z.number().int().min(0).default(0),
  tax_rate: z.union([z.literal(0), z.literal(5), z.literal(12), z.literal(18), z.literal(28)]).default(18),
  due_in_days: z.number().int().min(0).max(180).default(30),
  notes: z.string().max(500).default(""),
  terms: z.string().max(500).default("Net 30. Bank transfer to the account on this invoice."),
  send: z.boolean().default(false),
});

billingRoutes.post("/invoices", requirePermission("invoices:write"), validate("body", createInvoice), async (req, res) => {
  const b = input<z.infer<typeof createInvoice>>(res, "body");
  const s = scope(req);
  if (!(await prisma.customer.findFirst({ where: { ...s, id: b.customer_id } }))) throw badRequest(`No customer ${b.customer_id} in ${s.environment}.`);
  const subtotal = b.items.reduce((a, i) => a + i.quantity * i.unit_price, 0);
  if (b.discount > subtotal) throw badRequest("The discount is larger than the subtotal.");
  const tax = Math.round((subtotal - b.discount) * (b.tax_rate / 100));
  const now = new Date();
  const fy = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const count = await prisma.invoice.count({ where: { merchantId: s.merchantId } });
  const invoice = await prisma.invoice.create({
    data: {
      id: makeId("inv", rng, 10), number: `KB/${fy}-${String((fy + 1) % 100).padStart(2, "0")}/${String(count + 1).padStart(4, "0")}`,
      ...s, customerId: b.customer_id, status: b.send ? "SENT" : "DRAFT", issuedAt: now, dueAt: new Date(now.getTime() + b.due_in_days * 86_400_000),
      subtotal, discount: b.discount, taxRate: b.tax_rate, tax, total: subtotal - b.discount + tax, amountPaid: 0, notes: b.notes, terms: b.terms,
      items: { create: b.items.map((i) => ({ name: i.name, hsn: i.hsn, quantity: i.quantity, unitPrice: i.unit_price })) },
    },
    include: { items: true },
  });
  await audit(s.merchantId, req.auth!.userId, "invoice.created", invoice.id, req.ip ?? "");
  res.status(201).json({ data: invoice });
});

billingRoutes.post("/invoices/:id/send", requirePermission("invoices:write"), async (req, res) => {
  const s = scope(req);
  const r = await prisma.invoice.updateMany({ where: { ...s, id: String(req.params.id), status: "DRAFT" }, data: { status: "SENT", issuedAt: new Date() } });
  if (r.count !== 1) throw conflict("Only draft invoices can be sent.");
  await audit(s.merchantId, req.auth!.userId, "invoice.sent", String(req.params.id), req.ip ?? "");
  res.json({ data: await prisma.invoice.findUnique({ where: { id: String(req.params.id) } }) });
});

/* ---------------------------------------------------------------- subscriptions */

billingRoutes.get("/subscriptions", requirePermission("payments:read"), async (req, res) => {
  const s = scope(req);
  const subs = await prisma.subscription.findMany({
    where: s, include: { plan: true, customer: { select: { id: true, name: true } } }, orderBy: { startedAt: "desc" },
  });
  const now = Date.now();
  const monthly = (sub: (typeof subs)[number]) => (sub.plan.cycle === "YEARLY" ? sub.plan.amount / 12 : sub.plan.amount);
  const live = subs.filter((x) => x.status !== "CANCELLED");
  const mrr = Math.round(live.reduce((a, x) => a + monthly(x), 0));
  const d30 = now - 30 * 86_400_000;
  const activeMonthAgo = subs.filter((x) => x.startedAt.getTime() < d30 && (!x.cancelledAt || x.cancelledAt.getTime() >= d30)).length;
  const churned30 = subs.filter((x) => x.cancelledAt && x.cancelledAt.getTime() >= d30).length;
  const renewals30 = await prisma.payment.groupBy({
    by: ["status"], where: { ...s, subscriptionId: { not: null }, createdAt: { gte: new Date(d30) } }, _count: true,
  });
  // Plans are merchant-wide; TEST copies carry a _test suffix.
  const plans = (await prisma.plan.findMany({ where: { merchantId: s.merchantId } }))
    .filter((p) => (s.environment === "TEST") === p.id.endsWith("_test"));
  res.json({
    data: subs,
    meta: {
      mrr, arr: mrr * 12, active: live.length, past_due: subs.filter((x) => x.status === "PAST_DUE").length,
      churn_rate_30d: activeMonthAgo ? churned30 / activeMonthAgo : 0, churned_30d: churned30,
      renewals_30d: renewals30.find((r) => r.status === "CAPTURED")?._count ?? 0,
      failed_renewals_30d: renewals30.find((r) => r.status === "FAILED")?._count ?? 0,
      plans: plans.map((p) => ({
        ...p, subscribers: live.filter((x) => x.planId === p.id).length,
      })),
    },
  });
});

billingRoutes.get("/subscriptions/:id", requirePermission("payments:read"), async (req, res) => {
  const sub = await prisma.subscription.findFirst({
    where: { ...scope(req), id: String(req.params.id) },
    include: { plan: true, customer: true, payments: { orderBy: { createdAt: "desc" }, select: { id: true, amount: true, status: true, createdAt: true, failureReason: true, methodType: true } } },
  });
  if (!sub) throw notFound("Subscription");
  res.json({ data: sub });
});

billingRoutes.post("/subscriptions/:id/cancel", requirePermission("subscriptions:write"), async (req, res) => {
  const s = scope(req);
  const r = await prisma.subscription.updateMany({ where: { ...s, id: String(req.params.id), status: { not: "CANCELLED" } }, data: { status: "CANCELLED", cancelledAt: new Date() } });
  if (r.count !== 1) throw conflict("This subscription is already cancelled.");
  await audit(s.merchantId, req.auth!.userId, "subscription.cancelled", String(req.params.id), req.ip ?? "");
  res.json({ data: await prisma.subscription.findUnique({ where: { id: String(req.params.id) }, include: { plan: true } }) });
});

/* ---------------------------------------------------------------- refunds & ledger */

billingRoutes.get("/refunds", requirePermission("payments:read"), validate("query", z.object(pageQuery)), async (req, res) => {
  const q = input<{ cursor?: string; limit: number }>(res, "query");
  const rows = await prisma.refund.findMany({
    where: { AND: [{ payment: scope(req) }, afterCursor(decodeCursor(q.cursor))] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: q.limit + 1,
    include: { payment: { select: { id: true, methodType: true, customer: { select: { name: true } } } } },
  });
  const p = page(rows, q.limit);
  res.json({ data: p.data, meta: { next_cursor: p.next_cursor } });
});

const ledgerQuery = z.object({ ...pageQuery, type: z.enum(["PAYMENT", "REFUND", "PAYOUT", "SETTLEMENT", "FEE"]).optional() });

billingRoutes.get("/ledger", requirePermission("payments:read"), validate("query", ledgerQuery), async (req, res) => {
  const q = input<z.infer<typeof ledgerQuery>>(res, "query");
  const rows = await prisma.transaction.findMany({
    where: { AND: [scope(req), q.type ? { type: q.type } : {}, afterCursor(decodeCursor(q.cursor))] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: q.limit + 1,
  });
  const p = page(rows, q.limit);
  // The balance is the account's current one, whatever page or filter is shown.
  const latest = await prisma.transaction.findFirst({ where: scope(req), orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { balance: true } });
  res.json({ data: p.data, meta: { next_cursor: p.next_cursor, balance: latest?.balance ?? 0 } });
});
