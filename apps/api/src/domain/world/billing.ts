import type { Prisma } from "../../generated/prisma/client.ts";
import { CATALOGUE, PLANS } from "../reference.ts";
import { makeId } from "../rng.ts";
import { type Ctx, DAY_MS, addMs, hours, minutes } from "./context.ts";
import type { Person } from "./people.ts";
import type { Outcome, Spec } from "./payments.ts";

const LINK_ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function shortUrl(ctx: Ctx): string {
  let s = "";
  for (let i = 0; i < 7; i++) s += LINK_ALPHABET[Math.floor(ctx.rng.next() * LINK_ALPHABET.length)];
  return `rzf.lk/${s}`;
}

/** Turns some checkout sales into payment-link sales and adds links nobody has paid yet. */
export function paymentLinks(ctx: Ctx, specs: Spec[], shoppers: Person[]) {
  const r = ctx.rng;
  const links: Prisma.PaymentLinkCreateManyInput[] = [];
  for (const spec of specs) {
    if (spec.fraud || !r.chance(0.06)) continue;
    const createdAt = addMs(spec.at, -minutes(r.int(10, 36 * 60)));
    const id = makeId("plink", r, 10);
    links.push({
      id, merchantId: ctx.merchantId, environment: ctx.environment, customerId: String(spec.person.row.id),
      amount: spec.amount, description: spec.description, shortUrl: shortUrl(ctx), status: "ACTIVE",
      createdAt, expiresAt: addMs(createdAt, 7 * DAY_MS),
    });
    spec.linkId = id;
    spec.channel = "link";
  }
  const open = Math.round(120 * ctx.scale) + 8;
  for (let i = 0; i < open; i++) {
    const createdAt = new Date(ctx.now.getTime() - r.int(0, 60) * DAY_MS - r.int(0, 86_399_999));
    const expiresAt = addMs(createdAt, (r.chance(0.5) ? 7 : 15) * DAY_MS);
    const person = r.pick(shoppers);
    const item = r.pick(CATALOGUE);
    links.push({
      id: makeId("plink", r, 10), merchantId: ctx.merchantId, environment: ctx.environment,
      customerId: r.chance(0.8) ? String(person.row.id) : null,
      amount: item.price * 100 * r.int(1, 3), description: item.name, shortUrl: shortUrl(ctx),
      status: r.chance(0.1) ? "CANCELLED" : expiresAt < ctx.now ? "EXPIRED" : "ACTIVE",
      createdAt, expiresAt,
    });
  }
  return links;
}

export function finalizeLinks(links: Prisma.PaymentLinkCreateManyInput[], outcomes: Outcome[]) {
  const paid = new Set(outcomes.filter((o) => o.payment.status === "CAPTURED" && o.payment.linkId).map((o) => o.payment.linkId));
  for (const link of links) if (paid.has(link.id)) link.status = "PAID";
}

function fiscalYear(d: Date): string {
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Corporate gifting orders, billed with GST and paid by bank transfer against terms. */
export function invoices(ctx: Ctx, corporates: Person[]) {
  const r = ctx.rng;
  const rows: Prisma.InvoiceCreateManyInput[] = [];
  const items: Prisma.InvoiceItemCreateManyInput[] = [];
  const specs: Spec[] = [];
  const count = Math.max(10, Math.round(190 * ctx.scale));
  const issued = Array.from({ length: count }, () => ctx.now.getTime() - r.next() * ctx.days * DAY_MS).sort((a, b) => a - b);
  let seq = 1;
  for (const t of issued) {
    const issuedAt = new Date(t);
    const customer = r.pick(corporates);
    const id = makeId("inv", r, 10);
    let subtotal = 0;
    const lines = r.int(1, 4);
    for (let i = 0; i < lines; i++) {
      const item = r.pick(CATALOGUE);
      const quantity = item.price > 6_000 ? r.int(2, 12) : r.int(10, 80);
      const unitPrice = Math.round(item.price * 0.9) * 100; // wholesale price
      subtotal += quantity * unitPrice;
      items.push({ invoiceId: id, name: item.name, hsn: item.hsn, quantity, unitPrice });
    }
    const discount = r.chance(0.3) ? Math.round(subtotal * r.pick([0.05, 0.08, 0.1])) : 0;
    const tax = Math.round((subtotal - discount) * 0.18);
    const total = subtotal - discount + tax;
    const termsDays = r.pick([15, 30, 45]);
    const dueAt = addMs(issuedAt, termsDays * DAY_MS);
    const ageDays = (ctx.now.getTime() - t) / DAY_MS;

    let status: Prisma.InvoiceCreateManyInput["status"];
    let amountPaid = 0;
    const pay = (fraction: number, at: Date) => {
      const amount = Math.round(total * fraction);
      amountPaid += amount;
      specs.push({
        at, person: customer, method: customer.preferred, amount,
        description: `Invoice KB/${fiscalYear(issuedAt)}/${String(seq).padStart(4, "0")}`,
        fraud: false, device: customer.homeDevice, ipCity: String(customer.row.city), ipCountry: "IN",
        channel: "invoice", invoiceId: id, force: true, retryable: false,
      });
    };
    if (ageDays < 1.5 && r.chance(0.5)) status = "DRAFT";
    else {
      const paysAfter = r.int(2, termsDays + 12);
      if (paysAfter < ageDays && r.chance(0.9)) {
        status = "PAID";
        pay(1, addMs(issuedAt, paysAfter * DAY_MS + hours(r.int(10, 17))));
      } else if (r.chance(0.25) && ageDays > 4) {
        status = "PARTIALLY_PAID";
        pay(r.pick([0.4, 0.5, 0.6]), addMs(issuedAt, Math.min(ageDays - 1, r.int(2, 10)) * DAY_MS));
      } else if (dueAt < ctx.now) status = "OVERDUE";
      else status = r.chance(0.55) ? "VIEWED" : "SENT";
    }
    rows.push({
      id, number: `KB/${fiscalYear(issuedAt)}/${String(seq++).padStart(4, "0")}`, merchantId: ctx.merchantId,
      environment: ctx.environment, customerId: String(customer.row.id), status, issuedAt, dueAt, subtotal,
      discount, taxRate: 18, tax, total, amountPaid,
      notes: r.pick([
        "Corporate Diwali gifting — deliver to the Bengaluru office reception.",
        "Branded packaging with company logo as approved on email.",
        "Split delivery across two offices; packing list attached.",
        "Thank you for your continued business.",
      ]),
      terms: `Net ${termsDays}. Bank transfer to the account on this invoice. Late payments attract 1.5% per month.`,
    });
  }
  return { rows, items, specs };
}

/** Marketplace sellers on Starter/Growth/Scale/Enterprise plans, charged by autopay. */
export function subscriptions(ctx: Ctx, sellers: Person[]) {
  const r = ctx.rng;
  const plans: Prisma.PlanCreateManyInput[] = PLANS.map((p) => ({
    id: ctx.environment === "LIVE" ? p.id : `${p.id}_test`, merchantId: ctx.merchantId, name: p.name,
    amount: p.amount, cycle: p.cycle,
  }));
  const subs: Prisma.SubscriptionCreateManyInput[] = [];
  const specs: Spec[] = [];
  for (const seller of sellers) {
    const planIdx = r.weighted([{ i: 0, weight: 45 }, { i: 1, weight: 32 }, { i: 2, weight: 16 }, { i: 3, weight: 7 }]).i;
    const plan = PLANS[planIdx]!;
    const startedAt = addMs(seller.row.createdAt as Date, hours(r.int(1, 72)));
    if (startedAt > ctx.now) continue;
    const id = makeId("sub", r, 10);
    const monthlyChurn = planIdx === 0 ? 0.045 : planIdx === 3 ? 0.01 : 0.025;
    const cycleDays = plan.cycle === "YEARLY" ? 365 : 30;
    let at = startedAt;
    let cancelledAt: Date | null = null;
    while (at <= ctx.now) {
      specs.push({
        at, person: seller, method: seller.preferred, amount: plan.amount, description: `${plan.name} plan — ${plan.cycle.toLowerCase()}`,
        fraud: false, device: seller.homeDevice, ipCity: String(seller.row.city), ipCountry: "IN",
        channel: "autopay", subscriptionId: id, retryable: false,
      });
      if (r.chance(monthlyChurn * (cycleDays / 30))) {
        cancelledAt = addMs(at, r.int(3, cycleDays - 2) * DAY_MS);
        if (cancelledAt > ctx.now) cancelledAt = null;
        break;
      }
      at = addMs(at, cycleDays * DAY_MS);
    }
    subs.push({
      id, merchantId: ctx.merchantId, environment: ctx.environment, customerId: String(seller.row.id),
      planId: String(plans[planIdx]!.id), status: cancelledAt ? "CANCELLED" : "ACTIVE", startedAt,
      nextBillingAt: at > ctx.now ? at : addMs(at, cycleDays * DAY_MS), cancelledAt, failedRenewals: 0,
    });
  }
  return { plans, subs, specs };
}

export function finalizeSubscriptions(subs: Prisma.SubscriptionCreateManyInput[], outcomes: Outcome[], now: Date) {
  const charges = new Map<string, Outcome[]>();
  for (const o of outcomes) {
    const sid = o.payment.subscriptionId;
    if (sid) charges.set(sid, [...(charges.get(sid) ?? []), o]);
  }
  for (const sub of subs) {
    const list = charges.get(sub.id) ?? [];
    sub.failedRenewals = list.filter((o) => o.payment.status === "FAILED").length;
    const last = list[list.length - 1];
    if (sub.status === "ACTIVE" && last?.payment.status === "FAILED" && now.getTime() - last.spec.at.getTime() < 10 * DAY_MS) {
      sub.status = "PAST_DUE";
    }
  }
}
