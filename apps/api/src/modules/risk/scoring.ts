import { buildFeatures, hourIst, type FeatureVector } from "../../domain/risk-features.ts";
import type { MethodType } from "../../domain/gateway.ts";
import { prisma } from "../../lib/prisma.ts";
import { scoreRisk } from "../../ml/client.ts";

export interface Attempt {
  merchantId: string;
  environment: "TEST" | "LIVE";
  customerId: string;
  deviceId: string;
  amount: number;
  methodType: MethodType;
  city: string;
  ipCity: string;
  ipCountry: string;
  at: Date;
}

/** The same features the model was trained on, computed from the database at payment time. */
export async function featuresFor(a: Attempt): Promise<{ features: FeatureVector; newDevice: boolean; velocity: number }> {
  const scope = { merchantId: a.merchantId, environment: a.environment };
  const [customer, history, seenDevice, velocity] = await Promise.all([
    prisma.customer.findUniqueOrThrow({ where: { id: a.customerId }, select: { createdAt: true } }),
    prisma.payment.aggregate({
      where: { ...scope, customerId: a.customerId, capturedAt: { not: null }, createdAt: { lt: a.at } },
      _count: true,
      _sum: { amount: true },
    }),
    prisma.payment.findFirst({ where: { ...scope, customerId: a.customerId, deviceId: a.deviceId }, select: { id: true } }),
    prisma.payment.count({ where: { ...scope, deviceId: a.deviceId, createdAt: { gte: new Date(a.at.getTime() - 3_600_000), lt: a.at } } }),
  ]);
  const count = history._count;
  const features = buildFeatures({
    amountPaise: a.amount,
    newDevice: !seenDevice,
    deviceVelocity: velocity,
    city: a.city,
    ipCity: a.ipCity,
    ipCountry: a.ipCountry,
    hourIst: hourIst(a.at),
    methodType: a.methodType,
    customerTenureDays: Math.floor((a.at.getTime() - customer.createdAt.getTime()) / 86_400_000),
    customerPriorPayments: count,
    customerAvgPaise: count ? (history._sum.amount ?? 0) / count : 0,
  });
  return { features, newDevice: !seenDevice, velocity };
}

export async function assess(a: Attempt) {
  const { features, newDevice, velocity } = await featuresFor(a);
  const [score] = await scoreRisk([features]);
  return { features, newDevice, velocity, score: score! };
}
