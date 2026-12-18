import { type Request, type Response, Router } from "express";
import { permissionsFor } from "../../auth/permissions.ts";
import { SESSION_COOKIE } from "../../auth/tokens.ts";
import { env, isProd } from "../../config/env.ts";
import { requireAuth, requireSession } from "../../middleware/auth.ts";
import { input, validate } from "../../middleware/validate.ts";
import { prisma } from "../../lib/prisma.ts";
import { demoSchema, forgotSchema, loginSchema, resetSchema, signupSchema } from "./schemas.ts";
import * as auth from "./service.ts";
import type { z } from "zod";

export const authRoutes = Router();

const client = (req: Request) => ({ ip: req.ip ?? "unknown", userAgent: req.get("user-agent") ?? "unknown" });

function setCookie(res: Response, session: { token: string; expiresAt: Date }) {
  res.cookie(SESSION_COOKIE, session.token, {
    httpOnly: true, // never readable by page scripts
    secure: isProd,
    sameSite: "lax",
    path: "/",
    expires: session.expiresAt,
  });
}

authRoutes.post("/login", validate("body", loginSchema), async (req, res) => {
  const { email, password } = input<z.infer<typeof loginSchema>>(res, "body");
  setCookie(res, await auth.login(email, password, client(req)));
  res.json({ data: { ok: true } });
});

authRoutes.post("/signup", validate("body", signupSchema), async (req, res) => {
  setCookie(res, await auth.signup(input<z.infer<typeof signupSchema>>(res, "body"), client(req)));
  res.status(201).json({ data: { ok: true } });
});

authRoutes.post("/demo", validate("body", demoSchema), async (req, res) => {
  setCookie(res, await auth.demo(input<z.infer<typeof demoSchema>>(res, "body").role, client(req)));
  res.json({ data: { ok: true } });
});

authRoutes.post("/forgot-password", validate("body", forgotSchema), async (req, res) => {
  await auth.forgot(input<z.infer<typeof forgotSchema>>(res, "body").email, client(req), env.WEB_ORIGIN);
  res.status(202).json({ data: { message: "If that email has an account, a reset link is on its way." } });
});

authRoutes.post("/reset-password", validate("body", resetSchema), async (req, res) => {
  const { token, password } = input<z.infer<typeof resetSchema>>(res, "body");
  await auth.reset(token, password, client(req));
  res.json({ data: { ok: true } });
});

authRoutes.post("/logout", requireAuth, requireSession, async (req, res) => {
  await auth.logout(req.auth!.sessionId!);
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.json({ data: { ok: true } });
});

authRoutes.get("/me", requireAuth, requireSession, async (req, res) => {
  const a = req.auth!;
  const merchant = await prisma.merchant.findUniqueOrThrow({ where: { id: a.merchantId } });
  res.json({
    data: {
      user: { id: a.userId, name: a.name, email: a.email, role: a.role },
      merchant: { id: merchant.id, name: merchant.name, legalName: merchant.legalName, gstin: merchant.gstin },
      permissions: { TEST: permissionsFor(a.role, "TEST"), LIVE: permissionsFor(a.role, "LIVE") },
      demo: merchant.id === "mer_KESARBAZAAR",
    },
  });
});
