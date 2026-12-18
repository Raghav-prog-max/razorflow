import { Router } from "express";
import { conflict } from "../../lib/errors.ts";
import { prisma } from "../../lib/prisma.ts";
import { requirePermission, requireSession, scope } from "../../middleware/auth.ts";
import { audit } from "./audit.ts";

export const securityRoutes = Router();
securityRoutes.use(requireSession);

/** Everyone may see and end their own sessions; the merchant-wide view needs security:read. */
securityRoutes.get("/sessions", async (req, res) => {
  const a = req.auth!;
  const sessions = await prisma.session.findMany({
    where: { userId: a.userId!, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, take: 20,
  });
  res.json({ data: sessions.map((s) => ({ ...s, current: s.id === a.sessionId })) });
});

securityRoutes.post("/sessions/:id/revoke", async (req, res) => {
  const a = req.auth!;
  const r = await prisma.session.updateMany({ where: { id: String(req.params.id), userId: a.userId!, revokedAt: null }, data: { revokedAt: new Date() } });
  if (r.count !== 1) throw conflict("That session has already ended.");
  await audit(a.merchantId, a.userId, "session.revoked", String(req.params.id), req.ip ?? "");
  res.json({ data: { ok: true } });
});

securityRoutes.get("/overview", requirePermission("security:read"), async (req, res) => {
  const s = scope(req);
  const [users, keys, endpoints, logins, auditLog] = await Promise.all([
    prisma.user.findMany({ where: { merchantId: s.merchantId }, include: { role: true }, orderBy: { createdAt: "asc" } }),
    prisma.apiKey.findMany({ where: { merchantId: s.merchantId }, select: { id: true, name: true, prefix: true, last4: true, environment: true, lastUsedAt: true, revokedAt: true, createdAt: true } }),
    prisma.webhookEndpoint.findMany({ where: { merchantId: s.merchantId }, select: { id: true, url: true, environment: true, signingLast4: true, enabled: true } }),
    prisma.auditLog.findMany({ where: { merchantId: s.merchantId, action: { startsWith: "auth." } }, orderBy: { createdAt: "desc" }, take: 25, include: { user: { select: { name: true } } } }),
    prisma.auditLog.findMany({ where: { merchantId: s.merchantId, NOT: { action: { startsWith: "auth." } } }, orderBy: { createdAt: "desc" }, take: 40, include: { user: { select: { name: true } } } }),
  ]);
  const now = Date.now();
  res.json({
    data: {
      users: users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role.key, two_factor: u.twoFactor, last_login_at: u.lastLoginAt })),
      two_factor_coverage: users.length ? users.filter((u) => u.twoFactor).length / users.length : 0,
      api_keys: keys.map((k) => ({
        ...k, masked: `${k.prefix}••••••••••${k.last4}`,
        state: k.revokedAt ? "revoked" : k.lastUsedAt && now - k.lastUsedAt.getTime() < 30 * 86_400_000 ? "active" : "idle",
        age_days: Math.floor((now - k.createdAt.getTime()) / 86_400_000),
      })),
      webhooks: endpoints.map((e) => ({ ...e, signing: "HMAC-SHA256", secret: `whsec_••••••••${e.signingLast4}` })),
      login_activity: logins.map((l) => ({ id: l.id, action: l.action, user: l.user?.name ?? null, target: l.target, ip: l.ip, at: l.createdAt })),
      audit_log: auditLog.map((l) => ({ id: l.id, action: l.action, user: l.user?.name ?? null, target: l.target, ip: l.ip, at: l.createdAt })),
      environment: s.environment,
    },
  });
});
