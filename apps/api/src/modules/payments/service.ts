import type { Prisma } from "../../generated/prisma/client.ts";
import { fees, simulateGateway, type MethodType } from "../../domain/gateway.ts";
import { Rng, makeId } from "../../domain/rng.ts";
import { badRequest, conflict, notFound } from "../../lib/errors.ts";
import { afterCursor, decodeCursor, page } from "../../lib/pagination.ts";
import { prisma } from "../../lib/prisma.ts";
import { appendLedger } from "../ledger/service.ts";
import { assess } from "../risk/scoring.ts";
import { emit, paymentEntity } from "../webhooks/emit.ts";
import type { CreateBody, ListQuery } from "./schemas.ts";

type Scope = { merchantId: string; environment: "TEST" | "LIVE" };
const rng = new Rng((Date.now() ^ 0xbeef) >>> 0);

export const listSelect = {
  id: true, amount: true, currency: true, status: true, methodType: true, bank: true, createdAt: true,
  latencyMs: true, description: true, failureReason: true, city: true, orderId: true,
  customer: { select: { id: true, name: true, email: true } },
  risk: { select: { score: true, level: true, decision: true } },
} satisfies Prisma.PaymentSelect;

export function listWhere(scope: Scope, q: Partial<ListQuery>): Prisma.PaymentWhereInput {
  const where: Prisma.PaymentWhereInput = { ...scope };
  if (q.status?.length) where.status = { in: q.status };
  if (q.method?.length) where.methodType = { in: q.method };
  if (q.risk?.length) where.risk = { level: { in: q.risk } };
  if (q.customer) where.customerId = q.customer;
  if (q.min !== undefined || q.max !== undefined) where.amount = { gte: q.min, lte: q.max };
  if (q.from || q.to) where.createdAt = { gte: q.from, lte: q.to };
  if (q.q) {
    const term = q.q;
    where.OR = [
      { id: { startsWith: term, mode: "insensitive" } },
      { orderId: { startsWith: term, mode: "insensitive" } },
      { customer: { name: { contains: term, mode: "insensitive" } } },
      { customer: { email: { contains: term, mode: "insensitive" } } },
    ];
  }
  return where;
}

export async function list(scope: Scope, q: ListQuery) {
  const where = listWhere(scope, q);
  const [rows, total] = await Promise.all([
    prisma.payment.findMany({
      where: { AND: [where, afterCursor(decodeCursor(q.cursor))] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: q.limit + 1,
      select: listSelect,
    }),
    prisma.payment.count({ where }),
  ]);
  return { ...page(rows, q.limit), total };
}

/** Everything a support engineer needs on one payment, including the API exchange that made it. */
export async function detail(scope: Scope, id: string) {
  const p = await prisma.payment.findFirst({
    where: { ...scope, id },
    include: {
      customer: true, method: true, order: true, risk: true, refunds: { orderBy: { createdAt: "asc" } },
      link: { select: { id: true, shortUrl: true } }, invoice: { select: { id: true, number: true } },
      subscription: { select: { id: true, plan: { select: { name: true } } } },
    },
  });
  if (!p) throw notFound("Payment");
  const events = await prisma.webhookEvent.findMany({
    where: { payload: { path: ["payload", "payment", "entity", "id"], equals: p.id } },
    include: { attempts: { orderBy: { attempt: "asc" } }, endpoint: { select: { url: true } } },
    orderBy: { createdAt: "asc" },
  });
  return { payment: p, timeline: timeline(p), inspector: inspector(p), webhooks: events };
}

type Full = Prisma.PaymentGetPayload<{ include: { risk: true; refunds: true } }>;

function timeline(p: Full) {
  const at = (d: Date, ms: number) => new Date(d.getTime() + ms);
  const steps: { key: string; label: string; at: Date | null; state: "done" | "failed" | "pending" | "skipped"; detail?: string }[] = [
    { key: "created", label: "Payment initiated", at: p.createdAt, state: "done", detail: `${p.methodType} · ${p.bank}` },
  ];
  const failed = p.status === "FAILED";
  const blocked = failed && p.failureReason?.startsWith("Blocked");
  steps.push({
    key: "risk", label: "Risk evaluation", at: at(p.createdAt, 35), state: blocked ? "failed" : "done",
    detail: p.risk ? `${p.risk.score}/100 · ${p.risk.decision.toLowerCase()} · ${p.risk.modelVersion}` : undefined,
  });
  steps.push({
    key: "authenticated", label: "Payment authenticated", at: p.authorizedAt ?? (failed && !blocked ? at(p.createdAt, p.latencyMs) : null),
    state: p.authorizedAt ? "done" : failed && !blocked ? "failed" : blocked ? "skipped" : "pending",
    detail: failed && !blocked ? p.failureReason ?? undefined : `${p.latencyMs} ms at the network`,
  });
  steps.push({ key: "captured", label: "Payment captured", at: p.capturedAt, state: p.capturedAt ? "done" : failed ? "skipped" : "pending", detail: p.captureMode === "manual" ? "manual capture" : undefined });
  steps.push({ key: "settlement_initiated", label: "Settlement initiated", at: p.capturedAt ? at(p.capturedAt, 86_400_000) : null, state: p.settledAt ? "done" : p.capturedAt ? "pending" : "skipped", detail: "T+2 batch" });
  steps.push({ key: "settled", label: "Settlement completed", at: p.settledAt, state: p.settledAt ? "done" : p.capturedAt ? "pending" : "skipped", detail: p.settlementId ?? undefined });
  for (const r of p.refunds) steps.push({ key: `refund_${r.id}`, label: `Refund ${r.status === "PROCESSED" ? "processed" : "pending"}`, at: r.createdAt, state: r.status === "PROCESSED" ? "done" : "pending", detail: `${r.id} · ${r.reason}` });
  if (p.chargebackAt) steps.push({ key: "chargeback", label: "Chargeback received", at: p.chargebackAt, state: "failed", detail: "Disputed by the cardholder's bank" });
  return steps;
}

/** The API exchange that created this payment, reconstructed from what was stored. */
function inspector(p: Full) {
  const key = p.environment === "LIVE" ? "rf_live_••••••••" : "rf_test_••••••••";
  const status = p.status === "FAILED" ? (p.failureReason?.startsWith("Blocked") ? 402 : 400) : 200;
  return {
    request: {
      method: "POST",
      path: "/v1/payments",
      headers: {
        Authorization: `Basic ${key}`, "Content-Type": "application/json",
        "Idempotency-Key": p.idempotencyKey ?? `idem_${p.id.slice(4).toLowerCase()}`, "User-Agent": "razorflow-node/2.4.1",
      },
      body: {
        amount: p.amount, currency: p.currency, customer_id: p.customerId, order_id: p.orderId, method: p.methodType.toLowerCase(),
        description: p.description, capture: p.captureMode,
      },
    },
    response: {
      status,
      latency_ms: p.latencyMs + 38,
      headers: { "X-Request-Id": `req_${p.id.slice(4).toLowerCase()}`, "Content-Type": "application/json" },
      body: status === 200
        ? { id: p.id, entity: "payment", status: p.status === "AUTHORIZED" ? "authorized" : "captured", amount: p.amount, currency: p.currency, fee: p.fee, tax: p.tax, method: p.methodType.toLowerCase(), created_at: Math.floor(p.createdAt.getTime() / 1000) }
        : { error: { code: status === 402 ? "RISK_BLOCKED" : "PAYMENT_FAILED", description: p.failureReason, payment_id: p.id } },
    },
  };
}

/**
 * Creates a payment and runs it through the simulated gateway. Idempotent on the
 * Idempotency-Key header: the same key returns the first result, never a second charge.
 */
const riskSummary = { score: true, level: true, decision: true, modelVersion: true } as const;

export async function create(scope: Scope, body: CreateBody, idempotencyKey: string | undefined) {
  if (idempotencyKey) {
    const existing = await prisma.payment.findUnique({ where: { idempotencyKey: `${scope.merchantId}:${idempotencyKey}` }, include: { risk: { select: riskSummary } } });
    if (existing) {
      if (existing.amount !== body.amount || existing.customerId !== body.customer_id) {
        throw conflict("This Idempotency-Key was already used with a different request.");
      }
      return { payment: existing, replayed: true };
    }
  }
  const customer = await prisma.customer.findFirst({ where: { ...scope, id: body.customer_id }, include: { methods: true } });
  if (!customer) throw badRequest(`No customer ${body.customer_id} in ${scope.environment}.`);
  const method = customer.methods.find((m) => m.type === body.method);
  const at = new Date();
  const deviceId = "dev_DASHBOARD"; // created by a merchant user, not a shopper device
  const risk = await assess({
    ...scope, customerId: customer.id, deviceId, amount: body.amount, methodType: body.method,
    city: customer.city, ipCity: customer.city, ipCountry: "IN", at,
  });
  const gateway = simulateGateway(rng, body.method as MethodType, body.amount, scope.environment);
  const blocked = risk.score.decision === "BLOCK";
  const ok = !blocked && gateway.ok;
  const status = ok ? (body.capture === "manual" ? "AUTHORIZED" : "CAPTURED") : "FAILED";
  const { fee, tax } = ok && status === "CAPTURED" ? fees(body.method, body.amount) : { fee: 0, tax: 0 };
  const authorizedAt = ok ? new Date(at.getTime() + gateway.latencyMs) : null;

  const payment = await prisma.$transaction(async (tx) => {
    const order = await tx.order.create({
      data: { id: makeId("order", rng, 12), ...scope, customerId: customer.id, amount: body.amount, receipt: `RF/${Date.now()}`, status: ok ? "PAID" : "ATTEMPTED", createdAt: at },
    });
    const p = await tx.payment.create({
      data: {
        id: makeId("pay", rng, 10), ...scope, orderId: order.id, customerId: customer.id, methodId: method?.id ?? null,
        methodType: body.method, bank: method?.bank ?? "—", amount: body.amount, fee, tax, status,
        failureReason: blocked ? `Blocked by risk engine (score ${risk.score.score})` : gateway.ok ? null : gateway.reason,
        description: body.description, city: customer.city, state: customer.state, deviceId, newDevice: risk.newDevice,
        ipCity: customer.city, ipCountry: "IN", deviceVelocity: risk.velocity, latencyMs: gateway.latencyMs,
        captureMode: body.capture, idempotencyKey: idempotencyKey ? `${scope.merchantId}:${idempotencyKey}` : null,
        metadata: { ...body.metadata, channel: "dashboard", features: risk.features } as Prisma.InputJsonValue,
        createdAt: at, authorizedAt, capturedAt: status === "CAPTURED" ? new Date(authorizedAt!.getTime() + 600) : null,
        risk: { create: { score: risk.score.score, level: risk.score.level, decision: risk.score.decision, reasons: risk.score.reasons as unknown as Prisma.InputJsonValue, modelVersion: risk.score.modelVersion, createdAt: at } },
      },
      include: { risk: { select: riskSummary } },
    });
    if (status === "CAPTURED") {
      await appendLedger(tx, scope, [
        { type: "PAYMENT", amount: p.amount, paymentId: p.id, description: `Payment ${p.id}` },
        ...(fee ? [{ type: "FEE" as const, amount: -(fee + tax), paymentId: p.id, description: `Fee + GST on ${p.id}` }] : []),
      ]);
    }
    return p;
  });
  await emit(scope, status === "FAILED" ? "payment.failed" : status === "CAPTURED" ? "payment.captured" : "payment.authorized", paymentEntity(payment));
  return { payment, replayed: false };
}

export async function capture(scope: Scope, id: string) {
  const p = await prisma.payment.findFirst({ where: { ...scope, id } });
  if (!p) throw notFound("Payment");
  if (p.status !== "AUTHORIZED") throw conflict(`Only authorized payments can be captured; this one is ${p.status.toLowerCase()}.`);
  const { fee, tax } = fees(p.methodType, p.amount);
  const updated = await prisma.$transaction(async (tx) => {
    // Conditional update: two concurrent captures cannot both succeed.
    const res = await tx.payment.updateMany({ where: { id, status: "AUTHORIZED" }, data: { status: "CAPTURED", capturedAt: new Date(), fee, tax } });
    if (res.count !== 1) throw conflict("This payment was captured by another request.");
    await appendLedger(tx, scope, [
      { type: "PAYMENT", amount: p.amount, paymentId: id, description: `Payment ${id}` },
      ...(fee ? [{ type: "FEE" as const, amount: -(fee + tax), paymentId: id, description: `Fee + GST on ${id}` }] : []),
    ]);
    return tx.payment.findUniqueOrThrow({ where: { id } });
  });
  await emit(scope, "payment.captured", paymentEntity(updated));
  return updated;
}

export async function refund(scope: Scope, id: string, amount: number | undefined, reason: string) {
  const p = await prisma.payment.findFirst({ where: { ...scope, id }, include: { refunds: true } });
  if (!p) throw notFound("Payment");
  if (p.status !== "CAPTURED") throw conflict(`Only captured payments can be refunded; this one is ${p.status.toLowerCase()}.`);
  const refunded = p.refunds.reduce((a, r) => a + r.amount, 0);
  const value = amount ?? p.amount - refunded;
  if (value <= 0 || refunded + value > p.amount) throw badRequest(`At most ₹${((p.amount - refunded) / 100).toFixed(2)} can still be refunded.`);
  const result = await prisma.$transaction(async (tx) => {
    const r = await tx.refund.create({ data: { id: makeId("rfnd", rng, 10), paymentId: id, amount: value, reason, status: "PROCESSED", createdAt: new Date() } });
    if (refunded + value === p.amount) await tx.payment.update({ where: { id }, data: { status: "REFUNDED" } });
    await appendLedger(tx, scope, [{ type: "REFUND", amount: -value, paymentId: id, description: `Refund ${r.id}` }]);
    return r;
  });
  await emit(scope, "refund.processed", { id: result.id, entity: "refund", amount: value, payment_id: id, currency: "INR" });
  return result;
}
