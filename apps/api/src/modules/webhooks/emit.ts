import type { Prisma } from "../../generated/prisma/client.ts";
import { Rng, makeId } from "../../domain/rng.ts";
import { prisma } from "../../lib/prisma.ts";

const rng = new Rng((Date.now() ^ 0x5eed) >>> 0);

/**
 * Records an event for every endpoint subscribed to it. Demo endpoints live on
 * `.example` hosts that cannot resolve, so delivery is simulated: a 200 with a
 * plausible latency, stored exactly as a real attempt would be.
 */
export async function emit(scope: { merchantId: string; environment: "TEST" | "LIVE" }, type: string, entity: Record<string, unknown>) {
  const endpoints = await prisma.webhookEndpoint.findMany({ where: { ...scope, enabled: true, events: { has: type } } });
  const now = new Date();
  for (const endpoint of endpoints) {
    const id = makeId("evt", rng, 10);
    const payload = { id, event: type, created_at: Math.floor(now.getTime() / 1000), payload: { [type.split(".")[0]!]: { entity } } };
    await prisma.webhookEvent.create({
      data: {
        id, endpointId: endpoint.id, type, createdAt: now, payload: payload as Prisma.InputJsonValue,
        attempts: { create: { attempt: 1, httpStatus: 200, latencyMs: Math.round(rng.logNormal(140, 0.5)), response: '{"received":true}', createdAt: new Date(now.getTime() + 300) } },
      },
    });
  }
}

export function paymentEntity(p: { id: string; amount: number; status: string; methodType: string; orderId: string | null; customerId: string; failureReason: string | null; createdAt: Date }) {
  return {
    id: p.id, entity: "payment", amount: p.amount, currency: "INR", status: p.status.toLowerCase(), method: p.methodType.toLowerCase(),
    order_id: p.orderId, customer_id: p.customerId, error_description: p.failureReason, created_at: Math.floor(p.createdAt.getTime() / 1000),
  };
}
