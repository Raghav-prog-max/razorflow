import type { Prisma } from "../../generated/prisma/client.ts";
import { finalizeLinks, finalizeSubscriptions, invoices, paymentLinks, subscriptions } from "./billing.ts";
import { type WorldOptions, makeCtx } from "./context.ts";
import { apiKeys, webhooks } from "./developer.ts";
import { ledger, payouts, refundsAndSettlements } from "./money-out.ts";
import { checkoutSpecs, processPayments } from "./payments.ts";
import { makePeople } from "./people.ts";

export type { WorldOptions } from "./context.ts";

export interface World {
  customers: Prisma.CustomerCreateManyInput[];
  methods: Prisma.PaymentMethodCreateManyInput[];
  orders: Prisma.OrderCreateManyInput[];
  links: Prisma.PaymentLinkCreateManyInput[];
  invoices: Prisma.InvoiceCreateManyInput[];
  invoiceItems: Prisma.InvoiceItemCreateManyInput[];
  plans: Prisma.PlanCreateManyInput[];
  subscriptions: Prisma.SubscriptionCreateManyInput[];
  payments: Prisma.PaymentCreateManyInput[];
  risks: Prisma.RiskAssessmentCreateManyInput[];
  refunds: Prisma.RefundCreateManyInput[];
  payouts: Prisma.PayoutCreateManyInput[];
  transactions: Prisma.TransactionCreateManyInput[];
  apiKeys: Prisma.ApiKeyCreateManyInput[];
  webhookEndpoints: Prisma.WebhookEndpointCreateManyInput[];
  webhookEvents: Prisma.WebhookEventCreateManyInput[];
  webhookDeliveries: Prisma.WebhookDeliveryCreateManyInput[];
  /** Ground truth the platform never sees: which attempts the fraud ring made. */
  fraudPaymentIds: Set<string>;
}

/** A merchant's whole book, deterministic in (seed, now). */
export function generateWorld(options: WorldOptions): World {
  const ctx = makeCtx(options);
  const people = makePeople(ctx);
  const shoppers = people.filter((p) => p.segment === "shopper");
  const corporates = people.filter((p) => p.segment === "corporate");
  const sellers = people.filter((p) => p.segment === "seller");

  const { specs, fraudPeople } = checkoutSpecs(ctx, people);
  const links = paymentLinks(ctx, specs, shoppers);
  const inv = invoices(ctx, corporates);
  const subs = subscriptions(ctx, sellers);
  const { outcomes, risks, orders } = processPayments(ctx, [...specs, ...inv.specs, ...subs.specs]);
  finalizeLinks(links, outcomes);
  finalizeSubscriptions(subs.subs, outcomes, ctx.now);
  const { refunds } = refundsAndSettlements(ctx, outcomes);
  const hooks = webhooks(ctx, outcomes);

  const everyone = [...people, ...fraudPeople];
  return {
    customers: everyone.map((p) => p.row),
    methods: everyone.flatMap((p) => p.methods),
    orders,
    links,
    invoices: inv.rows,
    invoiceItems: inv.items,
    plans: subs.plans,
    subscriptions: subs.subs,
    payments: outcomes.map((o) => o.payment),
    risks,
    refunds,
    payouts: payouts(ctx, sellers),
    transactions: ledger(ctx, outcomes, refunds),
    apiKeys: apiKeys(ctx),
    webhookEndpoints: hooks.endpoints,
    webhookEvents: hooks.events,
    webhookDeliveries: hooks.deliveries.filter((d) => new Date(d.createdAt) <= ctx.now),
    fraudPaymentIds: new Set(outcomes.filter((o) => o.spec.fraud).map((o) => String(o.payment.id))),
  };
}
