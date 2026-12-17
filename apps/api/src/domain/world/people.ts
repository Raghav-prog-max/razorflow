import type { Prisma } from "../../generated/prisma/client.ts";
import { BANKS, CITIES, FIRST, LAST, NETWORKS, WALLETS } from "../reference.ts";
import { makeId } from "../rng.ts";
import { type Ctx, DAY_MS, addMs } from "./context.ts";

export type Segment = "shopper" | "corporate" | "seller";

export interface Person {
  row: Prisma.CustomerCreateManyInput;
  segment: Segment;
  /** How often this person buys, relative to others (a long tail). */
  weight: number;
  homeDevice: string;
  methods: Prisma.PaymentMethodCreateManyInput[];
  preferred: Prisma.PaymentMethodCreateManyInput;
}

const CORPORATES = [
  "Northwind Interiors LLP", "Saffron Hospitality Pvt Ltd", "Bluecrest Consulting Pvt Ltd",
  "Tanjore Software Labs", "Monsoon Media Pvt Ltd", "Arcadia Realty Developers",
  "Peepal Tree Schools Trust", "Indigo Loop Logistics", "Coromandel Health Pvt Ltd",
  "Vistara Events & Weddings", "Lotus Pond Resorts", "Quill & Ledger Advisors LLP",
  "Deccan Craft Breweries", "Malabar Coast Hotels", "Silverline Fintech Pvt Ltd",
  "Banyan Analytics Pvt Ltd", "Orchid Architects", "Kaveri Clean Energy Ltd",
];

const CRAFTS = [
  "Block Prints", "Brassware", "Handlooms", "Pottery", "Woodcraft", "Dhurries", "Ceramics",
  "Candles", "Bamboo Works", "Jute Studio", "Terracotta", "Weaves",
];
const SUFFIX = ["Co", "Studio", "House", "Collective", "Traders", "& Sons", "Atelier"];

/** Masked at rest: the platform never needs a customer's full phone number to show it. */
function maskedPhone(ctx: Ctx): string {
  const r = ctx.rng;
  return `+91 ${r.pick(["9", "8", "7"])}${r.int(0, 9)}••• ••${r.int(100, 999)}`;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "");
}

function methodsFor(ctx: Ctx, customerId: string, name: string, segment: Segment) {
  const r = ctx.rng;
  const bank = r.weighted(BANKS);
  const handle = slug(name.split(" ")[0] ?? "user") + r.int(1, 99);
  const upi: Prisma.PaymentMethodCreateManyInput = {
    id: makeId("pm", r, 12), customerId, type: "UPI", label: `${handle}@${bank.upi}`, bank: bank.name,
  };
  const net = r.weighted(NETWORKS).name;
  const last4 = String(r.int(1000, 9999));
  const card: Prisma.PaymentMethodCreateManyInput = {
    id: makeId("pm", r, 12), customerId, type: "CARD", label: `${bank.name} ${net} •• ${last4}`,
    network: net, last4, bank: bank.name,
  };
  const nb: Prisma.PaymentMethodCreateManyInput = {
    id: makeId("pm", r, 12), customerId, type: "NETBANKING", label: `${bank.name} Netbanking`, bank: bank.name,
  };
  const walletName = r.pick(WALLETS);
  const wallet: Prisma.PaymentMethodCreateManyInput = {
    id: makeId("pm", r, 12), customerId, type: "WALLET", label: walletName, bank: walletName,
  };
  if (segment === "corporate") return { methods: [nb, card], preferred: nb };
  if (segment === "seller") return { methods: [card, upi], preferred: r.chance(0.6) ? card : upi };
  const roll = r.next();
  const preferred = roll < 0.6 ? upi : roll < 0.84 ? card : roll < 0.94 ? nb : wallet;
  const methods = [preferred, ...(preferred === upi ? [card] : [upi])];
  return { methods, preferred };
}

function person(ctx: Ctx, segment: Segment, name: string, createdAt: Date, weight: number): Person {
  const r = ctx.rng;
  const place = r.weighted(CITIES);
  const id = makeId("cus", r, 6);
  const domain = segment === "shopper" ? "example.com" : `${slug(name).split(".")[0]}.example`;
  const email =
    segment === "shopper" ? `${slug(name)}${r.int(1, 99)}@${domain}` : `accounts@${domain}`;
  const { methods, preferred } = methodsFor(ctx, id, name, segment);
  return {
    row: {
      id, merchantId: ctx.merchantId, environment: ctx.environment, name, email,
      phone: maskedPhone(ctx), city: place.city, state: place.state, createdAt,
    },
    segment, weight, homeDevice: makeId("dev", r, 8), methods, preferred,
  };
}

export function makePeople(ctx: Ctx): Person[] {
  const r = ctx.rng;
  const out: Person[] = [];
  const shoppers = Math.max(400, Math.round(12_000 * ctx.scale));
  const span = ctx.days * DAY_MS;
  const start = ctx.now.getTime() - span;
  for (let i = 0; i < shoppers; i++) {
    const name = `${r.pick(FIRST)} ${r.pick(LAST)}`;
    // A few customers predate the window; later sign-ups skew recent as the merchant grows.
    const at = i < shoppers * 0.05
      ? new Date(start - r.int(1, 200) * DAY_MS)
      : new Date(start + span * Math.sqrt(r.next()) * 0.97);
    // Purchase frequency is heavy-tailed: a few loyal regulars, many one-time buyers.
    out.push(person(ctx, "shopper", name, at, r.logNormal(1, 1)));
  }
  for (const name of CORPORATES.slice(0, Math.max(4, Math.round(CORPORATES.length * Math.min(1, ctx.scale * 2))))) {
    out.push(person(ctx, "corporate", name, new Date(start + r.next() * span * 0.5), 1));
  }
  const sellers = Math.max(12, Math.round(260 * ctx.scale));
  for (let i = 0; i < sellers; i++) {
    const place = r.weighted(CITIES);
    const name = `${place.city} ${r.pick(CRAFTS)} ${r.pick(SUFFIX)}`;
    out.push(person(ctx, "seller", name, new Date(start + r.next() * span * 0.85), 1));
  }
  return out;
}

/** A fresh account a fraudster makes minutes before trying a stolen card. */
export function makeFraudAccount(ctx: Ctx, at: Date): Person {
  const r = ctx.rng;
  const p = person(ctx, "shopper", `${r.pick(FIRST)} ${r.pick(LAST)}`, addMs(at, -r.int(2, 40) * 60_000), 0);
  // Fraudsters pay by card; give them a card as the preferred method.
  const card = p.methods.find((m) => m.type === "CARD") ?? p.preferred;
  return { ...p, preferred: card };
}
