import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.ts";
import { makeId } from "../rng.ts";
import { type Ctx, DAY_MS, addMs, hours } from "./context.ts";
import type { Outcome } from "./payments.ts";

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/**
 * API keys. The secret is random and thrown away: only its digest and last four
 * characters are stored, so not even the seed can print a working key.
 */
export function apiKeys(ctx: Ctx): Prisma.ApiKeyCreateManyInput[] {
  const prefix = ctx.environment === "LIVE" ? "rf_live_" : "rf_test_";
  return [
    { name: "Storefront backend", days: 300, used: true },
    { name: "Seller onboarding service", days: 120, used: true },
    { name: "Old checkout (revoked)", days: 340, used: false, revoked: 200 },
  ].map((k) => {
    const secret = randomBytes(24).toString("base64url");
    return {
      merchantId: ctx.merchantId, environment: ctx.environment, name: k.name, prefix,
      last4: secret.slice(-4).toUpperCase(), secretHash: sha256(prefix + secret),
      createdAt: new Date(ctx.now.getTime() - k.days * DAY_MS),
      lastUsedAt: k.used ? new Date(ctx.now.getTime() - ctx.rng.int(5, 600) * 1000) : null,
      revokedAt: k.revoked ? new Date(ctx.now.getTime() - k.revoked * DAY_MS) : null,
    };
  });
}

const RESPONSES: Record<number, string> = {
  200: '{"received":true}',
  202: '{"queued":true}',
  500: '{"error":"internal error"}',
  502: "<html><body>502 Bad Gateway</body></html>",
  504: "upstream request timeout",
};

/** Webhook endpoints and the last week's deliveries, failures and retries included. */
export function webhooks(ctx: Ctx, outcomes: Outcome[]) {
  const r = ctx.rng;
  const host = ctx.environment === "LIVE" ? "api.kesarbazaar.example" : "staging-api.kesarbazaar.example";
  const endpoints: Prisma.WebhookEndpointCreateManyInput[] = [
    { id: makeId("we", r, 8), merchantId: ctx.merchantId, environment: ctx.environment, url: `https://${host}/hooks/razorflow`,
      events: ["payment.captured", "payment.failed", "refund.processed"], signingLast4: makeId("x", r, 4).slice(2),
      enabled: true, createdAt: new Date(ctx.now.getTime() - 280 * DAY_MS) },
    { id: makeId("we", r, 8), merchantId: ctx.merchantId, environment: ctx.environment, url: `https://${host}/billing/events`,
      events: ["subscription.charged", "invoice.paid"], signingLast4: makeId("x", r, 4).slice(2),
      enabled: true, createdAt: new Date(ctx.now.getTime() - 200 * DAY_MS) },
  ];
  const events: Prisma.WebhookEventCreateManyInput[] = [];
  const deliveries: Prisma.WebhookDeliveryCreateManyInput[] = [];
  const since = ctx.now.getTime() - 7 * DAY_MS;
  // The orders service had a bad deploy for 40 minutes yesterday evening.
  const outageFrom = ctx.now.getTime() - hours(26);
  const outageTo = outageFrom + 40 * 60_000;
  for (const { payment } of outcomes) {
    const at = new Date(payment.capturedAt ?? payment.createdAt);
    if (at.getTime() < since || (payment.status !== "CAPTURED" && payment.status !== "FAILED")) continue;
    const billing = Boolean(payment.subscriptionId || payment.invoiceId);
    const type = payment.subscriptionId ? "subscription.charged" : payment.invoiceId ? "invoice.paid" : payment.status === "CAPTURED" ? "payment.captured" : "payment.failed";
    if (billing && payment.status !== "CAPTURED") continue;
    const id = makeId("evt", r, 10);
    const endpoint = endpoints[billing ? 1 : 0]!;
    events.push({
      id, endpointId: endpoint.id, type, createdAt: at,
      payload: {
        id, event: type, created_at: Math.floor(at.getTime() / 1000),
        payload: { payment: { entity: {
          id: payment.id, amount: payment.amount, currency: "INR", status: String(payment.status).toLowerCase(),
          method: String(payment.methodType).toLowerCase(), order_id: payment.orderId, customer_id: payment.customerId,
          error_description: payment.failureReason ?? null,
        } } },
      },
    });
    const inOutage = !billing && at.getTime() >= outageFrom && at.getTime() <= outageTo;
    let attemptAt = addMs(at, r.int(150, 900));
    const plan: number[] = inOutage ? [502, 502, 200] : r.chance(0.012) ? [504, 200] : [r.chance(0.97) ? 200 : 202];
    if (!inOutage && r.chance(0.0015)) plan.splice(0, plan.length, 500, 500, 500, 500, 500); // exhausted
    plan.forEach((status, i) => {
      deliveries.push({
        eventId: id, attempt: i + 1, httpStatus: status, latencyMs: status === 504 ? 10_000 : Math.round(r.logNormal(140, 0.5)),
        response: RESPONSES[status] ?? "", createdAt: attemptAt,
      });
      attemptAt = addMs(attemptAt, 60_000 * Math.pow(2, i + 1) * 5); // backoff: 10m, 20m, 40m…
    });
  }
  return { endpoints, events, deliveries };
}
