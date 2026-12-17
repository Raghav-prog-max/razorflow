import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.ts";
import { requirePermission, scope } from "../../middleware/auth.ts";
import { input, validate } from "../../middleware/validate.ts";
import { listSelect } from "../payments/service.ts";
import { type Range, deep, overview } from "./service.ts";

export const analyticsRoutes = Router();
analyticsRoutes.use(requirePermission("analytics:read"));

const rangeQuery = z.object({ range: z.enum(["24h", "7d", "30d", "90d", "1y"]).default("30d") });

analyticsRoutes.get("/overview", validate("query", rangeQuery), async (req, res) => {
  res.json({ data: await overview(scope(req), input<{ range: Range }>(res, "query").range) });
});

analyticsRoutes.get("/deep", validate("query", rangeQuery), async (req, res) => {
  res.json({ data: await deep(scope(req), input<{ range: Range }>(res, "query").range) });
});

/** The live feed polls this with the newest timestamp it has; it returns only what is newer. */
const feedQuery = z.object({ since: z.coerce.date().optional(), limit: z.coerce.number().int().min(1).max(50).default(20) });

analyticsRoutes.get("/feed", validate("query", feedQuery), async (req, res) => {
  const q = input<z.infer<typeof feedQuery>>(res, "query");
  const rows = await prisma.payment.findMany({
    where: { ...scope(req), ...(q.since ? { createdAt: { gt: q.since } } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: q.limit,
    select: listSelect,
  });
  res.json({ data: rows, meta: { server_time: new Date().toISOString() } });
});
