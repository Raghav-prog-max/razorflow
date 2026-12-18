import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { prisma } from "../src/lib/prisma.ts";

/**
 * Runs against the seeded demo database (see the README). Everything it writes
 * is in the TEST environment of the demo merchant, and the key it creates is revoked.
 */
const app = createApp();
const as = async (role: string) => {
  const agent = request.agent(app);
  const r = await agent.post("/api/auth/demo").send({ role });
  expect(r.status).toBe(200);
  return agent;
};

let owner: ReturnType<typeof request.agent>;
let customerId: string;

beforeAll(async () => {
  owner = await as("OWNER");
  const r = await owner.get("/api/customers?limit=1").set("x-environment", "TEST");
  customerId = r.body.data[0].id;
});
afterAll(async () => { await prisma.$disconnect(); });

describe("authentication", () => {
  it("refuses requests without a session", async () => {
    const r = await request(app).get("/api/payments");
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe("UNAUTHORIZED");
    expect(r.body.error.request_id).toMatch(/^req_/);
  });

  it("refuses a forged token", async () => {
    const r = await request(app).get("/api/payments").set("Authorization", "Bearer not.a.jwt");
    expect(r.status).toBe(401);
  });

  it("ends a session for good on sign-out", async () => {
    const agent = await as("VIEWER");
    expect((await agent.post("/api/auth/logout").send({})).status).toBe(200);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });

  it("refuses form posts, which a cross-site page could forge", async () => {
    const r = await owner.post("/api/payments").type("form").send("amount=100");
    expect(r.status).toBe(400);
  });
});

describe("roles", () => {
  it("stops a viewer from creating payments", async () => {
    const viewer = await as("VIEWER");
    const r = await viewer.post("/api/payments").set("x-environment", "TEST").send({ amount: 10000, customer_id: customerId, method: "UPI", description: "test" });
    expect(r.status).toBe(403);
  });

  it("lets a developer create payments in TEST only", async () => {
    const dev = await as("DEVELOPER");
    const body = { amount: 10000, customer_id: customerId, method: "UPI", description: "vitest developer payment" };
    expect((await dev.post("/api/payments").set("x-environment", "TEST").send(body)).status).toBe(201);
    const live = await dev.post("/api/payments").set("x-environment", "LIVE").send(body);
    expect(live.status).toBe(403);
    expect(live.body.error.message).toMatch(/TEST only/);
  });
});

describe("payments", () => {
  it("validates amounts in paise and lists each bad field", async () => {
    const r = await owner.post("/api/payments").set("x-environment", "TEST").send({ amount: 99.5, customer_id: customerId, method: "UPI", description: "x" });
    expect(r.status).toBe(400);
    expect(r.body.error.details.some((d: { field: string }) => d.field.includes("amount"))).toBe(true);
  });

  it("scores every payment and never charges twice for one Idempotency-Key", async () => {
    const key = `vitest-${randomUUID()}`;
    const body = { amount: 129900, customer_id: customerId, method: "UPI", description: "vitest idempotent payment" };
    const first = await owner.post("/api/payments").set("x-environment", "TEST").set("Idempotency-Key", key).send(body);
    expect(first.status).toBe(201);
    expect(first.body.data.risk.score).toBeGreaterThanOrEqual(0);
    const again = await owner.post("/api/payments").set("x-environment", "TEST").set("Idempotency-Key", key).send(body);
    expect(again.status).toBe(200);
    expect(again.headers["idempotent-replayed"]).toBe("true");
    expect(again.body.data.id).toBe(first.body.data.id);
    const changed = await owner.post("/api/payments").set("x-environment", "TEST").set("Idempotency-Key", key).send({ ...body, amount: 5000 });
    expect(changed.status).toBe(409);
  });

  it("keeps test and live data apart", async () => {
    const created = await owner.post("/api/payments").set("x-environment", "TEST").send({ amount: 10000, customer_id: customerId, method: "CARD", description: "vitest env check" });
    expect((await owner.get(`/api/payments/${created.body.data.id}`).set("x-environment", "LIVE")).status).toBe(404);
    expect((await owner.get(`/api/payments/${created.body.data.id}`).set("x-environment", "TEST")).status).toBe(200);
  });

  it("will not refund more than was captured", async () => {
    const p = await owner.post("/api/payments").set("x-environment", "TEST").send({ amount: 10000, customer_id: customerId, method: "UPI", description: "vitest refund" });
    if (p.body.data.status !== "CAPTURED") return; // the simulated gateway declined it
    const r = await owner.post(`/api/payments/${p.body.data.id}/refunds`).set("x-environment", "TEST").send({ amount: 20000, reason: "too much" });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
});

describe("payouts", () => {
  it("requires an Idempotency-Key", async () => {
    const r = await owner.post("/api/payouts").set("x-environment", "TEST")
      .send({ recipient_name: "Vitest Vendor", account: { type: "vpa", vpa: "vendor@okhdfc" }, amount: 10000, purpose: "vendor_payment", mode: "UPI" });
    expect(r.status).toBe(400);
  });
});

describe("API keys", () => {
  it("authenticate with the key's own environment and scope, and stop working when revoked", async () => {
    const created = await owner.post("/api/developer/keys").set("x-environment", "TEST").send({ name: "vitest key" });
    expect(created.status).toBe(201);
    const secret: string = created.body.data.secret;
    expect(secret).toMatch(/^rf_test_/);
    const listed = await owner.get("/api/developer/keys").set("x-environment", "TEST");
    expect(JSON.stringify(listed.body)).not.toContain(secret);

    const bearer = { Authorization: `Bearer ${secret}` };
    expect((await request(app).get("/api/payments?limit=1").set(bearer)).status).toBe(200);
    expect((await request(app).get("/api/payments?limit=1").set(bearer).set("x-environment", "LIVE")).status).toBe(400);
    expect((await request(app).get("/api/developer/keys").set(bearer)).status).toBe(403);
    expect((await request(app).get("/api/auth/me").set(bearer)).status).toBe(403);

    await owner.post(`/api/developer/keys/${created.body.data.id}/revoke`).set("x-environment", "TEST").send({});
    expect((await request(app).get("/api/payments?limit=1").set(bearer)).status).toBe(401);
  });
});
