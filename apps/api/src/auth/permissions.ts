import type { RoleKey } from "../generated/prisma/enums.ts";

/**
 * What each role may do. Routes ask for a permission, never for a role, so a new
 * role is one row here rather than a hunt through every handler.
 */
export const PERMISSIONS = [
  "payments:read", "payments:write", "refunds:write",
  "links:write", "invoices:write", "subscriptions:write",
  "payouts:read", "payouts:write",
  "customers:read",
  "risk:read", "risk:review",
  "analytics:read",
  "developer:read", "developer:write",
  "security:read", "security:write",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = new Set<Permission>(PERMISSIONS);
const READ: Permission[] = ["payments:read", "customers:read", "analytics:read", "risk:read"];

export const ROLE_PERMISSIONS: Record<RoleKey, ReadonlySet<Permission>> = {
  OWNER: ALL,
  ADMIN: new Set([...PERMISSIONS].filter((p) => p !== "security:write")),
  DEVELOPER: new Set([...READ, "payments:write", "links:write", "developer:read", "developer:write"]),
  FINANCE: new Set([...READ, "payments:write", "refunds:write", "links:write", "invoices:write", "subscriptions:write", "payouts:read", "payouts:write"]),
  SUPPORT: new Set([...READ, "refunds:write", "links:write", "risk:review"]),
  VIEWER: new Set(READ),
};

/** Developers build against TEST; moving real money is someone else's job. */
const TEST_ONLY: Partial<Record<RoleKey, ReadonlySet<Permission>>> = {
  DEVELOPER: new Set(["payments:write", "links:write"]),
};

/**
 * What a secret API key may do: the server-to-server surface. No team, key,
 * webhook or security management, and no fraud reviews: those need a person.
 */
export const API_KEY_PERMISSIONS: ReadonlySet<Permission> = new Set([
  "payments:read", "payments:write", "refunds:write", "links:write", "invoices:write",
  "subscriptions:write", "payouts:read", "payouts:write", "customers:read",
]);

export function can(role: RoleKey, permission: Permission, environment: "TEST" | "LIVE"): boolean {
  if (!ROLE_PERMISSIONS[role].has(permission)) return false;
  if (environment === "LIVE" && TEST_ONLY[role]?.has(permission)) return false;
  return true;
}

export function permissionsFor(role: RoleKey, environment: "TEST" | "LIVE"): Permission[] {
  return PERMISSIONS.filter((p) => can(role, p, environment));
}
