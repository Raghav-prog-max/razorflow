import type { NextFunction, Request, Response } from "express";
import { createHash } from "node:crypto";
import { API_KEY_PERMISSIONS, type Permission, can } from "../auth/permissions.ts";
import { SESSION_COOKIE, verifySession } from "../auth/tokens.ts";
import { badRequest, forbidden, unauthorized } from "../lib/errors.ts";
import { prisma } from "../lib/prisma.ts";

/**
 * Verifies the JWT, then checks its session row: a signed token for a revoked
 * session (signed out, password reset, "end session" in the Security Center) is refused.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.get("authorization");
  const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE] ?? (header?.startsWith("Bearer ") ? header.slice(7) : undefined);
  if (!token) return next(unauthorized());
  if (/^rf_(test|live)_/.test(token)) return apiKeyAuth(req, token, next);
  const claims = verifySession(token);
  if (!claims) return next(unauthorized("Your session has expired. Sign in again."));
  const session = await prisma.session.findUnique({
    where: { id: claims.sid },
    include: { user: { include: { role: true } } },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date() || session.userId !== claims.sub) {
    return next(unauthorized("This session was ended. Sign in again."));
  }
  req.auth = {
    userId: session.userId, sessionId: session.id, merchantId: session.user.merchantId,
    // The role is read from the database, not the token, so a demotion applies at once.
    role: session.user.role.key, name: session.user.name, email: session.user.email,
  };
  next();
}

/**
 * Secret keys: only a SHA-256 digest is stored, so the lookup is by digest. The key's
 * prefix decides the environment; an X-Environment header that disagrees is an error
 * rather than silently ignored, so a test key can never touch live money.
 */
async function apiKeyAuth(req: Request, token: string, next: NextFunction) {
  const key = await prisma.apiKey.findUnique({ where: { secretHash: createHash("sha256").update(token).digest("hex") } });
  if (!key || key.revokedAt) return next(unauthorized("This API key is invalid or was revoked."));
  const header = req.get("x-environment")?.toUpperCase();
  if (header && header !== key.environment) return next(badRequest(`This is a ${key.environment} key; drop the X-Environment header or send ${key.environment}.`));
  req.environment = key.environment;
  if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) {
    await prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  }
  req.auth = { userId: null, sessionId: null, apiKeyId: key.id, merchantId: key.merchantId, role: "DEVELOPER", name: `API key ${key.name}`, email: "" };
  next();
}

/** For routes that only make sense for a person at the dashboard: sessions, sign-out, profile. */
export function requireSession(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth?.sessionId) return next(forbidden("This endpoint needs a dashboard session, not an API key."));
  next();
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(unauthorized());
    if (req.auth.apiKeyId) {
      return API_KEY_PERMISSIONS.has(permission) ? next() : next(forbidden(`API keys cannot use ${permission}. Do this from the dashboard.`));
    }
    if (!can(req.auth.role, permission, req.environment)) {
      const live = req.environment === "LIVE" && can(req.auth.role, permission, "TEST");
      return next(forbidden(live
        ? `Your role can do this in TEST only. Switch to TEST, or ask an Owner or Admin.`
        : `Your role (${req.auth.role.toLowerCase()}) does not have ${permission}.`));
    }
    next();
  };
}

/** The merchant and environment every query must be scoped to. */
export function scope(req: Request) {
  if (!req.auth) throw unauthorized();
  return { merchantId: req.auth.merchantId, environment: req.environment };
}
