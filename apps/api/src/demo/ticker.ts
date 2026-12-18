import type { Prisma } from "../generated/prisma/client.ts";
import { DEMO_MERCHANT_ID } from "../domain/demo.ts";
import { fees, simulateGateway, type MethodType } from "../domain/gateway.ts";
import { CATALOGUE, CITIES } from "../domain/reference.ts";
import { Rng, makeId } from "../domain/rng.ts";
import { log } from "../lib/logger.ts";
import { prisma } from "../lib/prisma.ts";
import { appendLedger } from "../modules/ledger/service.ts";
import { assess } from "../modules/risk/scoring.ts";
import { emit, paymentEntity } from "../modules/webhooks/emit.ts";

/**
 * Keeps the demo workspace alive: every few seconds a simulated shopper pays, and
 * now and then the fraud ring tries a burst. Each one goes through the same risk
 * model, ledger and webhooks as a real payment, and is tagged `demo-simulator`.
 * It only ever writes to the demo merchant.
 */
export function startDemoTicker(seconds: number, maxPayments = 0): () => void {
  if (seconds <= 0) return () => {};
  const rng = new Rng((Date.now() ^ 0x71c4) >>> 0);
  const fraudDevice = makeId("dev", rng, 8);
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return; // never overlap ticks if the database is slow
    busy = true;
    underCap(maxPayments)
      .then((ok) => (ok ? tick(rng, fraudDevice) : undefined))
      .catch((err) => log.warn("demo tick failed", { err: String(err) }))
      .finally(() => {
        busy = false;
      });
  }, seconds * 1000);
  timer.unref();
  return () => clearInterval(timer);
}

let capLogged = false;
async function underCap(max: number) {
  if (!max) return true;
  const n = await prisma.payment.count({ where: { merchantId: DEMO_MERCHANT_ID } });
  if (n >= max && !capLogged) { capLogged = true; log.info("demo ticker paused at payment cap", { payments: n, max }); }
  return n < max;
}

async function tick(rng: Rng, fraudDevice: string) {
  const environment: "TEST" | "LIVE" = rng.chance(0.85) ? "LIVE" : "TEST";
  const scope = { merchantId: DEMO_MERCHANT_ID, environment };
  const count = await prisma.customer.count({ where: scope });
  if (!count) return;
  const fraud = rng.chance(0.04);
  const customer = await prisma.customer.findFirst({ where: scope, skip: rng.int(0, count - 1), include: { methods: true } });
  if (!customer || !customer.methods.length) return;
  const method = fraud ? customer.methods.find((m) => m.type === "CARD") ?? customer.methods[0]! : rng.pick(customer.methods);
  const items = fraud ? CATALOGUE.filter((c) => c.price > 6000) : CATALOGUE;
  const item = fraud ? rng.pick(items) : rng.weighted(items);
  const amount = (item.price * (fraud ? rng.int(1, 3) : 1) + (item.price < 1499 ? 79 : 0)) * 100;
  const ipCity = fraud ? rng.weighted(CITIES).city : customer.city;
  const at = new Date();
  const device = fraud ? fraudDevice : `dev_home_${customer.id.slice(4)}`;
  const risk = await assess({ ...scope, customerId: customer.id, deviceId: device, amount, methodType: method.type as MethodType, city: customer.city, ipCity, ipCountry: fraud && rng.chance(0.4) ? "NG" : "IN", at });
  const gateway = simulateGateway(rng, method.type as MethodType, amount, environment);
  const blocked = risk.score.decision === "BLOCK";
  const ok = gateway.ok && !blocked && !(fraud && rng.chance(0.3));
  const { fee, tax } = ok ? fees(method.type as MethodType, amount) : { fee: 0, tax: 0 };
  const status = ok ? "CAPTURED" : "FAILED";
  const payment = await prisma.$transaction(async (tx) => {
    const order = await tx.order.create({ data: { id: makeId("order", rng, 12), ...scope, customerId: customer.id, amount, receipt: `KB/${at.getUTCFullYear()}/${rng.int(50_000, 99_999)}`, status: ok ? "PAID" : "ATTEMPTED", createdAt: at } });
    const p = await tx.payment.create({
      data: {
        id: makeId("pay", rng, 10), ...scope, orderId: order.id, customerId: customer.id, methodId: method.id, methodType: method.type,
        bank: method.bank, amount, fee, tax, status,
        failureReason: blocked ? `Blocked by risk engine (score ${risk.score.score})` : ok ? null : gateway.ok ? "3-D Secure authentication failed" : gateway.reason,
        description: item.name, city: customer.city, state: customer.state, deviceId: device, newDevice: risk.newDevice, ipCity,
        ipCountry: risk.features.foreign_ip ? "NG" : "IN", deviceVelocity: risk.velocity, latencyMs: gateway.latencyMs,
        metadata: { channel: "demo-simulator", features: risk.features } as Prisma.InputJsonValue, createdAt: at,
        authorizedAt: ok ? new Date(at.getTime() + gateway.latencyMs) : null, capturedAt: ok ? new Date(at.getTime() + gateway.latencyMs + 700) : null,
        risk: { create: { score: risk.score.score, level: risk.score.level, decision: risk.score.decision, reasons: risk.score.reasons as unknown as Prisma.InputJsonValue, modelVersion: risk.score.modelVersion, createdAt: at } },
      },
    });
    if (ok) {
      await appendLedger(tx, scope, [
        { type: "PAYMENT", amount, paymentId: p.id, description: `Payment ${p.id}` },
        ...(fee ? [{ type: "FEE" as const, amount: -(fee + tax), paymentId: p.id, description: `Fee + GST on ${p.id}` }] : []),
      ]);
    }
    return p;
  });
  await emit(scope, ok ? "payment.captured" : "payment.failed", paymentEntity(payment));
}
