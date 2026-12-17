import type { NextFunction, Request, Response } from "express";
import { type Permission, can } from "../auth/permissions.ts";
import { SESSION_COOKIE, verifySession } from "../auth/tokens.ts";
import { forbidden, unauthorized } from "../lib/errors.ts";
import { prisma } from "../lib/prisma.ts";

/**
 * Verifies the JWT, then checks its session row: a signed token for a revoked
 * session (signed out, password reset, "end session" in the Security Center) is refused.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.get("authorization");
  const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE] ?? (header?.startsWith("Bearer ") ? header.slice(7) : undefined);
  if (!token) return next(unauthorized());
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

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(unauthorized());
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
