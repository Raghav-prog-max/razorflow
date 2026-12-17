import jwt from "jsonwebtoken";
import { env } from "../config/env.ts";
import type { RoleKey } from "../generated/prisma/enums.ts";

export const SESSION_COOKIE = "rf_session";
export const SESSION_HOURS = 8;

export interface Claims {
  /** User id. */
  sub: string;
  /** Session row id: revoking the row ends the session even before the JWT expires. */
  sid: string;
  mid: string;
  role: RoleKey;
}

export function signSession(claims: Claims): string {
  return jwt.sign(claims, env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: `${SESSION_HOURS}h`,
    issuer: "razorflow-api",
    audience: "razorflow-dashboard",
  });
}

export function verifySession(token: string): Claims | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ["HS256"], // never let the token pick its own algorithm
      issuer: "razorflow-api",
      audience: "razorflow-dashboard",
    });
    if (typeof decoded !== "object" || !decoded.sub || !("sid" in decoded)) return null;
    return decoded as unknown as Claims;
  } catch {
    return null;
  }
}
