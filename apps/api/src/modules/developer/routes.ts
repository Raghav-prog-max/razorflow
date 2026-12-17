import { createHash, createHmac, randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { Rng } from "../../domain/rng.ts";
import { conflict, notFound } from "../../lib/errors.ts";
import { afterCursor, decodeCursor, page, pageQuery } from "../../lib/pagination.ts";
import { prisma } from "../../lib/prisma.ts";
import { requirePermission, scope } from "../../middleware/auth.ts";
import { input, validate } from "../../middleware/validate.ts";
import { audit } from "../security/audit.ts";

export const developerRoutes = Router();
developerRoutes.use(requirePermission("developer:read"));
const rng = new Rng((Date.now() ^ 0xd3e) >>> 0);

/* ---------------------------------------------------------------- API keys */

developerRoutes.get("/keys", async (req, res) => {
  const keys = await prisma.apiKey.findMany({ where: scope(req), orderBy: { createdAt: "desc" } });
  // The digest never leaves the server; the UI gets the prefix and last four only.
  res.json({ data: keys.map(({ secretHash: _omit, ...k }) => ({ ...k, masked: `${k.prefix}••••••••••${k.last4}` })) });
});

const createKey = z.object({ name: z.string().trim().min(2).max(60) });

/** The only response that ever contains a secret. It is not stored and cannot be shown again. */
developerRoutes.post("/keys", requirePermission("developer:write"), validate("body", createKey), async (req, res) => {
  const s = scope(req);
  const prefix = s.environment === "LIVE" ? "rf_live_" : "rf_test_";
  const secret = randomBytes(24).toString("base64url");
  const key = await prisma.apiKey.create({
    data: {
      ...s, name: input<z.infer<typeof createKey>>(res, "body").name, prefix, last4: secret.slice(-4).toUpperCase(),
      secretHash: createHash("sha256").update(prefix + secret).digest("hex"), createdAt: new Date(),
    },
  });
  await audit(s.merchantId, req.auth!.userId, "api_key.created", `${prefix}••••${key.last4}`, req.ip ?? "");
  res.status(201).json({ data: { id: key.id, name: key.name, secret: prefix + secret, masked: `${prefix}••••••••••${key.last4}`, created_at: key.createdAt } });
});

developerRoutes.post("/keys/:id/revoke", requirePermission("developer:write"), async (req, res) => {
  const s = scope(req);
  const r = await prisma.apiKey.updateMany({ where: { ...s, id: String(req.params.id), revokedAt: null }, data: { revokedAt: new Date() } });
  if (r.count !== 1) throw conflict("This key is already revoked.");
  await audit(s.merchantId, req.auth!.userId, "api_key.revoked", String(req.params.id), req.ip ?? "");
  res.json({ data: { ok: true } });
});

/* ---------------------------------------------------------------- webhooks */

developerRoutes.get("/webhooks", async (req, res) => {
  const s = scope(req);
  const since = new Date(Date.now() - 7 * 86_400_000);
  const endpoints = await prisma.webhookEndpoint.findMany({ where: s, orderBy: { createdAt: "asc" } });
  const stats = await prisma.webhookDelivery.groupBy({
    by: ["httpStatus"], where: { event: { endpoint: s }, createdAt: { gte: since } }, _count: true, _avg: { latencyMs: true },
  });
  const total = stats.reduce((a, x) => a + x._count, 0);
  const ok = stats.filter((x) => x.httpStatus < 300).reduce((a, x) => a + x._count, 0);
  res.json({
    data: endpoints.map((e) => ({ ...e, signing_secret: `whsec_••••••••${e.signingLast4}` })),
    meta: { deliveries_7d: total, success_rate_7d: total ? ok / total : 1 },
  });
});

const eventsQuery = z.object({
  ...pageQuery,
  type: z.string().max(40).optional(),
  outcome: z.enum(["delivered", "retried", "failing"]).optional(),
});

developerRoutes.get("/webhooks/events", validate("query", eventsQuery), async (req, res) => {
  const q = input<z.infer<typeof eventsQuery>>(res, "query");
  const where = {
    endpoint: scope(req),
    ...(q.type ? { type: q.type } : {}),
    ...(q.outcome === "retried" ? { attempts: { some: { attempt: { gt: 1 } } } } : {}),
    ...(q.outcome === "failing" ? { attempts: { every: { httpStatus: { gte: 300 } } } } : {}),
    ...(q.outcome === "delivered" ? { attempts: { some: { httpStatus: { lt: 300 } } } } : {}),
  };
  const rows = await prisma.webhookEvent.findMany({
    where: { AND: [where, afterCursor(decodeCursor(q.cursor))] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: q.limit + 1,
    include: { attempts: { orderBy: { attempt: "asc" } }, endpoint: { select: { url: true } } },
  });
  const p = page(rows, q.limit);
  res.json({
    data: p.data.map(({ payload: _p, ...e }) => {
      const last = e.attempts[e.attempts.length - 1];
      return { ...e, http_status: last?.httpStatus ?? null, response_ms: last?.latencyMs ?? null, retries: Math.max(0, e.attempts.length - 1), delivered: e.attempts.some((a) => a.httpStatus < 300) };
    }),
    meta: { next_cursor: p.next_cursor },
  });
});

function signature(endpointId: string, body: string, t: number) {
  // Demo endpoints have no stored secret; derive a stable one so the header is real HMAC.
  const secret = createHash("sha256").update(`whsec:${endpointId}`).digest("hex");
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

developerRoutes.get("/webhooks/events/:id", async (req, res) => {
  const e = await prisma.webhookEvent.findFirst({
    where: { id: String(req.params.id), endpoint: scope(req) },
    include: { attempts: { orderBy: { attempt: "asc" } }, endpoint: true },
  });
  if (!e) throw notFound("Webhook event");
  const body = JSON.stringify(e.payload);
  const t = Math.floor(e.createdAt.getTime() / 1000);
  res.json({
    data: {
      ...e,
      request_headers: {
        "Content-Type": "application/json", "User-Agent": "RazorFlow-Webhooks/1.0", "X-RazorFlow-Event": e.type,
        "X-RazorFlow-Event-Id": e.id, "X-RazorFlow-Signature": signature(e.endpointId, body, t),
      },
    },
  });
});

/** Re-sends an event: a new attempt row, the same payload and event id (receivers dedupe on it). */
developerRoutes.post("/webhooks/events/:id/replay", requirePermission("developer:write"), async (req, res) => {
  const s = scope(req);
  const e = await prisma.webhookEvent.findFirst({ where: { id: String(req.params.id), endpoint: s }, include: { attempts: true } });
  if (!e) throw notFound("Webhook event");
  const attempt = await prisma.webhookDelivery.create({
    data: { eventId: e.id, attempt: e.attempts.length + 1, httpStatus: 200, latencyMs: Math.round(rng.logNormal(130, 0.4)), response: '{"received":true}', createdAt: new Date() },
  });
  await audit(s.merchantId, req.auth!.userId, "webhook.replayed", e.id, req.ip ?? "");
  res.status(201).json({ data: attempt });
});
