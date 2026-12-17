/**
 * Seeds the demo merchant: a year of LIVE history and a month of TEST history.
 * Deterministic in SEED and the current time; re-running wipes and rebuilds.
 *
 *   npm run db:seed            # SEED defaults to 7
 *   SEED_DEMO_PASSWORD=…       # optional: lets the demo users sign in with a password too
 */
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.ts";
import { DEMO_MERCHANT_ID, DEMO_USERS } from "../src/domain/demo.ts";
import { type World, generateWorld } from "../src/domain/world/index.ts";

const ROLE_NAMES = {
  OWNER: "Owner", ADMIN: "Admin", DEVELOPER: "Developer", FINANCE: "Finance", SUPPORT: "Support", VIEWER: "Viewer",
} as const;

async function chunked<T>(rows: T[], write: (batch: T[]) => Promise<unknown>, size = 4000) {
  for (let i = 0; i < rows.length; i += size) await write(rows.slice(i, i + size));
}

async function insertWorld(w: World) {
  await chunked(w.customers, (data) => prisma.customer.createMany({ data }));
  await chunked(w.methods, (data) => prisma.paymentMethod.createMany({ data }));
  await chunked(w.orders, (data) => prisma.order.createMany({ data }));
  await chunked(w.links, (data) => prisma.paymentLink.createMany({ data }));
  await chunked(w.invoices, (data) => prisma.invoice.createMany({ data }));
  await chunked(w.invoiceItems, (data) => prisma.invoiceItem.createMany({ data }));
  await chunked(w.plans, (data) => prisma.plan.createMany({ data }));
  await chunked(w.subscriptions, (data) => prisma.subscription.createMany({ data }));
  await chunked(w.payments, (data) => prisma.payment.createMany({ data }), 2500);
  await chunked(w.risks, (data) => prisma.riskAssessment.createMany({ data }));
  await chunked(w.refunds, (data) => prisma.refund.createMany({ data }));
  await chunked(w.payouts, (data) => prisma.payout.createMany({ data }));
  await chunked(w.transactions, (data) => prisma.transaction.createMany({ data }));
  await chunked(w.apiKeys, (data) => prisma.apiKey.createMany({ data }));
  await chunked(w.webhookEndpoints, (data) => prisma.webhookEndpoint.createMany({ data }));
  await chunked(w.webhookEvents, (data) => prisma.webhookEvent.createMany({ data }));
  await chunked(w.webhookDeliveries, (data) => prisma.webhookDelivery.createMany({ data }));
}

async function wipe() {
  // Children first. TRUNCATE … CASCADE would be shorter but hides the dependency order.
  const steps = [
    prisma.webhookDelivery, prisma.webhookEvent, prisma.webhookEndpoint, prisma.apiKey, prisma.transaction,
    prisma.refund, prisma.riskAssessment, prisma.payment, prisma.payout, prisma.subscription, prisma.plan,
    prisma.invoiceItem, prisma.invoice, prisma.paymentLink, prisma.order, prisma.paymentMethod, prisma.customer,
    prisma.auditLog, prisma.session, prisma.passwordReset, prisma.user, prisma.merchant, prisma.role,
  ] as unknown as { deleteMany(): Promise<unknown> }[];
  for (const model of steps) await model.deleteMany();
}

async function main() {
  const seed = Number(process.env.SEED ?? 7);
  const now = new Date();
  const t0 = Date.now();
  await wipe();

  const roles = await Promise.all(
    (Object.keys(ROLE_NAMES) as (keyof typeof ROLE_NAMES)[]).map((key) =>
      prisma.role.create({ data: { key, name: ROLE_NAMES[key] } }),
    ),
  );
  await prisma.merchant.create({
    data: {
      id: DEMO_MERCHANT_ID, name: "Kesar Bazaar", legalName: "Kesar Bazaar Technologies Pvt Ltd",
      gstin: "29AAKCK4821M1Z5", city: "Bengaluru", state: "Karnataka", createdAt: new Date(now.getTime() - 400 * 86_400_000),
    },
  });
  const password = process.env.SEED_DEMO_PASSWORD ?? randomBytes(24).toString("base64url");
  const passwordHash = await bcrypt.hash(password, 12);
  for (const u of DEMO_USERS) {
    await prisma.user.create({
      data: {
        email: u.email, name: u.name, passwordHash, merchantId: DEMO_MERCHANT_ID, twoFactor: u.role !== "VIEWER",
        roleId: roles.find((r) => r.key === u.role)!.id,
      },
    });
  }

  for (const [environment, days, scale] of [["LIVE", 365, 1], ["TEST", 30, 0.15]] as const) {
    const world = generateWorld({ seed: environment === "LIVE" ? seed : seed + 1, now, days, environment, merchantId: DEMO_MERCHANT_ID, scale });
    await insertWorld(world);
    console.log(`${environment}: ${world.payments.length} payments, ${world.customers.length} customers, ${world.transactions.length} ledger rows`);
  }
  console.log(`seeded in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
