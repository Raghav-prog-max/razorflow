import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { SESSION_HOURS, signSession } from "../../auth/tokens.ts";
import { DEMO_MERCHANT_ID, DEMO_USERS } from "../../domain/demo.ts";
import type { RoleKey } from "../../generated/prisma/enums.ts";
import { conflict, notFound, tooMany, unauthorized } from "../../lib/errors.ts";
import { log } from "../../lib/logger.ts";
import { prisma } from "../../lib/prisma.ts";
import { RateLimiter } from "../../lib/rate-limit.ts";
import { audit } from "../security/audit.ts";

const BCRYPT_ROUNDS = 12;
/** Compared against when the email is unknown, so a miss costs as long as a hit. */
const DUMMY_HASH = bcrypt.hashSync("razorflow-timing-equaliser", BCRYPT_ROUNDS);
const loginLimiter = new RateLimiter(5, 15 * 60_000);
const forgotLimiter = new RateLimiter(3, 60 * 60_000);

export interface ClientInfo {
  ip: string;
  userAgent: string;
}

async function openSession(user: { id: string; merchantId: string; role: { key: RoleKey } }, client: ClientInfo) {
  const session = await prisma.session.create({
    data: {
      userId: user.id, ip: client.ip, userAgent: client.userAgent.slice(0, 300),
      expiresAt: new Date(Date.now() + SESSION_HOURS * 3_600_000),
    },
  });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const token = signSession({ sub: user.id, sid: session.id, mid: user.merchantId, role: user.role.key });
  return { token, expiresAt: session.expiresAt };
}

export async function login(email: string, password: string, client: ClientInfo) {
  const key = `${client.ip}|${email}`;
  const wait = loginLimiter.hit(key);
  if (wait) throw tooMany(`Too many attempts. Try again in ${Math.ceil(wait / 60)} minutes.`);
  const user = await prisma.user.findUnique({ where: { email }, include: { role: true } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    if (user) await audit(user.merchantId, user.id, "auth.login_failed", user.email, client.ip);
    // Same message either way: the response must not reveal which emails exist.
    throw unauthorized("That email and password don't match.");
  }
  loginLimiter.reset(key);
  await audit(user.merchantId, user.id, "auth.login", user.email, client.ip);
  return openSession(user, client);
}

export async function signup(input: { name: string; company: string; email: string; password: string }, client: ClientInfo) {
  if (await prisma.user.findUnique({ where: { email: input.email } })) {
    throw conflict("An account with this email already exists. Sign in instead.");
  }
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const owner = await prisma.role.findUniqueOrThrow({ where: { key: "OWNER" } });
  const user = await prisma.user.create({
    data: {
      email: input.email, name: input.name, passwordHash, role: { connect: { id: owner.id } },
      // A new sign-up gets its own empty merchant: nothing from the demo book is visible to it.
      merchant: { create: { name: input.company, legalName: input.company, gstin: "", city: "", state: "" } },
    },
    include: { role: true },
  });
  await audit(user.merchantId, user.id, "auth.signup", user.email, client.ip);
  return openSession(user, client);
}

/** "Explore demo": a session as one of the demo merchant's users, no password involved. */
export async function demo(role: RoleKey, client: ClientInfo) {
  const email = DEMO_USERS.find((u) => u.role === role)!.email;
  const user = await prisma.user.findUnique({ where: { email }, include: { role: true } });
  if (!user || user.merchantId !== DEMO_MERCHANT_ID) throw notFound("Demo workspace (run the seed)");
  await audit(user.merchantId, user.id, "auth.demo", user.email, client.ip);
  return openSession(user, client);
}

export async function logout(sessionId: string) {
  await prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/** Always "accepted": the response never says whether the email has an account. */
export async function forgot(email: string, client: ClientInfo, resetBaseUrl: string) {
  if (forgotLimiter.hit(`${client.ip}|${email}`)) return;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return;
  const token = randomBytes(32).toString("base64url");
  await prisma.passwordReset.create({
    data: { userId: user.id, tokenHash: digest(token), expiresAt: new Date(Date.now() + 30 * 60_000) },
  });
  await audit(user.merchantId, user.id, "auth.reset_requested", user.email, client.ip);
  // No email provider in this project: outside production the link goes to the server log.
  if (process.env.NODE_ENV !== "production") log.info("password reset link (dev only)", { url: `${resetBaseUrl}/reset-password?token=${token}` });
}

export async function reset(token: string, password: string, client: ClientInfo) {
  const row = await prisma.passwordReset.findUnique({ where: { tokenHash: digest(token) }, include: { user: true } });
  if (!row || row.usedAt || row.expiresAt < new Date()) throw unauthorized("This reset link is invalid or has expired. Request a new one.");
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  await prisma.$transaction([
    prisma.user.update({ where: { id: row.userId }, data: { passwordHash } }),
    prisma.passwordReset.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    // A reset ends every session: whoever had the old password is signed out.
    prisma.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  await audit(row.user.merchantId, row.userId, "auth.password_reset", row.user.email, client.ip);
}
