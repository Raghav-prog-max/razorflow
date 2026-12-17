import type { Prisma } from "../../generated/prisma/client.ts";
import { BASE_FAILURE, CATALOGUE, CITIES, FAILURE_REASONS, HOURLY } from "../reference.ts";
import { buildFeatures, hourIst } from "../risk-features.ts";
import { rulesScore } from "../risk-rules.ts";
import { makeId } from "../rng.ts";
import { type Ctx, DAY_MS, addMs, hours, istMidnight, minutes } from "./context.ts";
import { type Person, makeFraudAccount } from "./people.ts";

type Method = Prisma.PaymentMethodCreateManyInput;
type MethodType = "UPI" | "CARD" | "NETBANKING" | "WALLET";

/** One payment attempt before the platform has decided anything about it. */
export interface Spec {
  at: Date;
  person: Person;
  method: Method;
  amount: number;
  description: string;
  fraud: boolean;
  device: string;
  ipCity: string;
  ipCountry: string;
  channel: "web" | "android" | "ios" | "link" | "invoice" | "autopay";
  orderId?: string;
  linkId?: string;
  invoiceId?: string;
  subscriptionId?: string;
  /** Invoice payments are bank transfers the merchant reconciles; they do not fail at checkout. */
  force?: boolean;
  /** A legitimate shopper may try again after a failure. */
  retryable: boolean;
}

export interface Outcome {
  spec: Spec;
  payment: Prisma.PaymentCreateManyInput;
}

const BANK_FAILURE: Record<string, number> = {
  HDFC: 0.85, ICICI: 0.9, SBI: 1.15, Axis: 1, Kotak: 0.9, "Yes Bank": 1.25, IndusInd: 1.1, PNB: 1.4,
};
const LATENCY: Record<MethodType, [number, number]> = {
  UPI: [240, 0.35], CARD: [185, 0.3], NETBANKING: [430, 0.35], WALLET: [150, 0.3],
};
const HOUR_WEIGHTS = HOURLY.map((weight, hour) => ({ hour, weight }));

function cart(ctx: Ctx, big = false): { amount: number; description: string } {
  const r = ctx.rng;
  const pool = big ? CATALOGUE.filter((c) => c.price >= 6_000) : CATALOGUE;
  const n = big ? r.int(1, 3) : r.chance(0.62) ? 1 : r.chance(0.74) ? 2 : 3;
  let rupees = 0;
  const names: string[] = [];
  for (let i = 0; i < n; i++) {
    const item = big ? r.pick(pool) : r.weighted(pool);
    const qty = !big && r.chance(0.12) ? 2 : 1;
    rupees += item.price * qty;
    names.push(item.name);
  }
  if (rupees < 1_499) rupees += 79; // shipping
  const description = names.length > 1 ? `${names[0]} + ${names.length - 1} more` : names[0]!;
  return { amount: rupees * 100, description };
}

function dayFactor(day: Date, d: number, days: number): number {
  const ist = new Date(day.getTime() + 5.5 * 3_600_000);
  const dow = ist.getUTCDay();
  const weekday = [1.2, 0.92, 0.9, 0.93, 0.97, 1.05, 1.15][dow]!;
  const m = ist.getUTCMonth();
  const date = ist.getUTCDate();
  // Navratri to Diwali (8 Nov 2026): the year's biggest gifting season.
  const festive = (m === 9 && date >= 15) || (m === 10 && date <= 10) ? 2.1 : 1;
  const growth = 0.55 + 0.45 * (1 - d / Math.max(days, 1));
  return weekday * festive * growth;
}

/** Weighted pick among shoppers who had signed up by `at` (shoppers sorted by sign-up). */
function pickShopper(ctx: Ctx, shoppers: Person[], cum: number[], at: Date): Person {
  let lo = 0;
  let hi = shoppers.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((shoppers[mid]!.row.createdAt as Date) <= at) lo = mid + 1;
    else hi = mid;
  }
  const n = Math.max(1, lo);
  const x = ctx.rng.next() * cum[n - 1]!;
  lo = 0;
  hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! < x) lo = mid + 1;
    else hi = mid;
  }
  return shoppers[lo]!;
}

/** Ordinary checkout traffic, payment-link sales and the fraud ring's bursts. */
export function checkoutSpecs(ctx: Ctx, people: Person[]): { specs: Spec[]; fraudPeople: Person[] } {
  const r = ctx.rng;
  const shoppers = people
    .filter((p) => p.segment === "shopper")
    .sort((a, b) => (a.row.createdAt as Date).getTime() - (b.row.createdAt as Date).getTime());
  const cum: number[] = [];
  shoppers.reduce((acc, p) => {
    cum.push(acc + p.weight);
    return acc + p.weight;
  }, 0);
  const fraudDevices = Array.from({ length: 15 }, () => makeId("dev", r, 8));
  const specs: Spec[] = [];
  const fraudPeople: Person[] = [];

  for (let d = ctx.days - 1; d >= 0; d--) {
    const day = istMidnight(ctx.now, d);
    const expected = 150 * ctx.scale * dayFactor(day, d, ctx.days);
    const count = Math.max(0, Math.round(expected * (1 + 0.08 * r.normal())));
    for (let i = 0; i < count; i++) {
      const at = addMs(day, hours(r.weighted(HOUR_WEIGHTS).hour) + r.int(0, 3_599_999));
      if (at > ctx.now) continue;
      const person = pickShopper(ctx, shoppers, cum, at);
      const { amount, description } = cart(ctx);
      // People travel and change phones: legitimate traffic trips the rules too.
      const traveling = r.chance(0.07);
      const newPhone = r.chance(0.04);
      const method =
        r.chance(0.85) ? person.preferred : r.pick(person.methods);
      specs.push({
        at, person, method, amount, description, fraud: false,
        device: newPhone ? makeId("dev", r, 8) : person.homeDevice,
        ipCity: traveling ? r.weighted(CITIES).city : String(person.row.city),
        ipCountry: traveling && r.chance(0.08) ? r.pick(["AE", "SG", "GB"]) : "IN",
        channel: r.weighted([
          { c: "web" as const, weight: 38 }, { c: "android" as const, weight: 47 }, { c: "ios" as const, weight: 15 },
        ]).c,
        retryable: true,
      });
    }

    // The fraud ring: a handful of devices trying stolen cards in bursts.
    const bursts = r.chance(0.65 * Math.min(1, ctx.scale * 4)) ? (r.chance(0.25) ? 2 : 1) : 0;
    for (let b = 0; b < bursts; b++) {
      const night = r.chance(0.6);
      const start = addMs(day, hours(night ? r.int(0, 4) : r.int(9, 22)) + r.int(0, 3_599_999));
      const device = r.pick(fraudDevices);
      const sophisticated = r.chance(0.4); // one careful attempt that looks ordinary
      const attempts = sophisticated ? 1 : r.int(2, 6);
      const ipCountry = !sophisticated && r.chance(0.3) ? r.pick(["NG", "US", "AE", "SG"]) : "IN";
      for (let a = 0; a < attempts; a++) {
        const at = addMs(start, minutes(a * r.int(1, 9)));
        if (at > ctx.now) continue;
        const account = makeFraudAccount(ctx, at);
        fraudPeople.push(account);
        const { amount, description } = sophisticated ? cart(ctx) : cart(ctx, true);
        specs.push({
          at, person: account, method: account.preferred, amount, description, fraud: true, device,
          ipCity: sophisticated ? String(account.row.city) : r.weighted(CITIES).city,
          ipCountry, channel: "web", retryable: false,
        });
      }
    }
  }
  return { specs, fraudPeople };
}

interface History {
  first: Date;
  count: number;
  total: number;
  devices: Set<string>;
}

/**
 * Runs every attempt through the platform in time order: features, the rules
 * scorer, the gateway's success or failure, retries, capture and settlement times.
 */
export function processPayments(ctx: Ctx, input: Spec[]) {
  const r = ctx.rng;
  const specs = [...input].sort((a, b) => a.at.getTime() - b.at.getTime());
  const history = new Map<string, History>();
  const deviceTimes = new Map<string, number[]>();
  const outcomes: Outcome[] = [];
  const risks: Prisma.RiskAssessmentCreateManyInput[] = [];
  const orders = new Map<string, Prisma.OrderCreateManyInput>();
  const incidentFrom = ctx.now.getTime() - hours(20);
  let receipt = 10_000;

  const run = (spec: Spec): Outcome => {
    const at = spec.at;
    const custId = String(spec.person.row.id);
    const h = history.get(custId) ?? { first: at, count: 0, total: 0, devices: new Set<string>() };
    const times = deviceTimes.get(spec.device) ?? [];
    const velocity = times.filter((t) => t < at.getTime() && t >= at.getTime() - hours(1)).length;
    const methodType = spec.method.type as MethodType;
    const features = buildFeatures({
      amountPaise: spec.amount,
      newDevice: !h.devices.has(spec.device),
      deviceVelocity: velocity,
      city: String(spec.person.row.city),
      ipCity: spec.ipCity,
      ipCountry: spec.ipCountry,
      hourIst: hourIst(at),
      methodType,
      customerTenureDays: Math.floor((at.getTime() - (spec.person.row.createdAt as Date).getTime()) / DAY_MS),
      customerPriorPayments: h.count,
      customerAvgPaise: h.count ? h.total / h.count : 0,
    });
    const risk = rulesScore(features);

    const orderId = spec.orderId ?? makeId("order", r, 12);
    if (!orders.has(orderId)) {
      orders.set(orderId, {
        id: orderId, merchantId: ctx.merchantId, environment: ctx.environment, customerId: custId,
        amount: spec.amount, receipt: `KB/${at.getUTCFullYear()}/${receipt++}`, status: "CREATED", createdAt: at,
      });
    }

    const bank = String(spec.method.bank);
    let pFail = (BASE_FAILURE[methodType] ?? 0.015) * (BANK_FAILURE[bank] ?? 1);
    const hour = hourIst(at);
    if (methodType === "CARD" && hour >= 20 && hour <= 22) pFail *= 2.6; // issuer ACS congestion
    const incident = methodType === "UPI" && bank === "SBI" && at.getTime() >= incidentFrom;
    if (incident) pFail = 0.16;
    if (spec.fraud) pFail += 0.3; // stolen cards fail 3-D Secure often
    const [median, sigma] = LATENCY[methodType];
    let latency = Math.round(r.logNormal(median * (incident ? 3.4 : 1), sigma));

    let status: Prisma.PaymentCreateManyInput["status"] = "CAPTURED";
    let failureReason: string | null = null;
    if (!spec.force && risk.decision === "BLOCK") {
      status = "FAILED";
      failureReason = `Blocked by risk engine (score ${risk.score})`;
    } else if (!spec.force && r.chance(pFail)) {
      status = "FAILED";
      failureReason = incident && r.chance(0.8) ? "Payer bank unavailable" : r.pick(FAILURE_REASONS[methodType]!);
      latency += r.int(80, 260);
    } else if (at.getTime() > ctx.now.getTime() - minutes(30)) {
      const roll = r.next();
      if (roll < 0.05) status = "CREATED";
      else if (roll < 0.11) status = "AUTHORIZED";
    }

    const authorizedAt = status === "CAPTURED" || status === "AUTHORIZED" ? addMs(at, latency) : null;
    const capturedAt = status === "CAPTURED" && authorizedAt ? addMs(authorizedAt, r.int(400, 2_400)) : null;
    const fee = capturedAt ? Math.round(spec.amount * ({ UPI: 0, CARD: 0.02, NETBANKING: 0.019, WALLET: 0.019 }[methodType])) : 0;
    const payment: Prisma.PaymentCreateManyInput = {
      id: makeId("pay", r, 10),
      merchantId: ctx.merchantId,
      environment: ctx.environment,
      orderId,
      customerId: custId,
      methodId: String(spec.method.id),
      methodType,
      bank,
      amount: spec.amount,
      fee,
      tax: Math.round(fee * 0.18),
      status,
      failureReason,
      description: spec.description,
      city: String(spec.person.row.city),
      state: String(spec.person.row.state),
      deviceId: spec.device,
      newDevice: features.new_device === 1,
      ipCity: spec.ipCity,
      ipCountry: spec.ipCountry,
      deviceVelocity: velocity,
      latencyMs: latency,
      captureMode: status === "AUTHORIZED" ? "manual" : "automatic",
      metadata: { channel: spec.channel, features },
      createdAt: at,
      authorizedAt,
      capturedAt,
      linkId: spec.linkId ?? null,
      invoiceId: spec.invoiceId ?? null,
      subscriptionId: spec.subscriptionId ?? null,
    };

    // The label arrives weeks later — or has not arrived yet for recent payments.
    if (capturedAt) {
      const p = spec.fraud ? 0.75 : 0.0008; // friendly fraud and disputes: rare, unpredictable
      if (r.chance(p)) {
        const cb = addMs(capturedAt, hours(24 * r.int(18, 55)));
        if (cb <= ctx.now) payment.chargebackAt = cb;
      }
    }

    // The last three days are still in the queue: a support team clears reviews, it never has none.
    const reviewed = risk.decision === "REVIEW" && at.getTime() < ctx.now.getTime() - hours(72);
    risks.push({
      paymentId: payment.id,
      score: risk.score,
      level: risk.level,
      decision: risk.decision,
      reasons: risk.reasons as unknown as Prisma.InputJsonValue,
      modelVersion: risk.modelVersion,
      reviewedBy: reviewed ? r.pick(["Ananya Iyer", "Farhan Qureshi"]) : null,
      reviewedAt: reviewed ? addMs(at, hours(r.int(1, 5))) : null,
      createdAt: at,
    });

    const order = orders.get(orderId)!;
    if (status === "CAPTURED" || status === "AUTHORIZED") order.status = "PAID";
    else if (order.status !== "PAID") order.status = "ATTEMPTED";

    times.push(at.getTime());
    deviceTimes.set(spec.device, times);
    h.devices.add(spec.device);
    if (capturedAt) {
      h.count += 1;
      h.total += spec.amount;
    }
    history.set(custId, h);
    return { spec, payment };
  };

  for (const spec of specs) {
    let out = run(spec);
    outcomes.push(out);
    // A shopper whose payment failed often tries again, sometimes with UPI instead.
    for (let attempt = 0; attempt < 2; attempt++) {
      const failed = out.payment.status === "FAILED" && !String(out.payment.failureReason).startsWith("Blocked");
      if (!failed || !spec.retryable || !r.chance(0.5)) break;
      const upi = spec.person.methods.find((m) => m.type === "UPI");
      const retry: Spec = {
        ...spec,
        at: addMs(out.spec.at, minutes(r.int(1, 6))),
        method: upi && r.chance(0.35) ? upi : out.spec.method,
        orderId: String(out.payment.orderId),
      };
      if (retry.at > ctx.now) break;
      out = run(retry);
      outcomes.push(out);
    }
  }
  return { outcomes, risks, orders: [...orders.values()] };
}
