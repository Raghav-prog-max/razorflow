import { Router } from "express";
import { prisma } from "../../lib/prisma.ts";
import { mlGet } from "../../ml/client.ts";

export const healthRoutes = Router();

/** Public status: what the dashboard's API-status pill and the uptime check read. */
healthRoutes.get("/", async (_req, res) => {
  const t0 = performance.now();
  const db = await prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
  const dbMs = Math.round(performance.now() - t0);
  const t1 = performance.now();
  const ml = await mlGet<{ ok: boolean; models: Record<string, string> }>("/health", 1500);
  const mlMs = Math.round(performance.now() - t1);
  res.status(db ? 200 : 503).json({
    data: {
      status: db ? (ml ? "operational" : "degraded") : "down",
      services: {
        api: { ok: true },
        database: { ok: db, latency_ms: dbMs },
        ml: { ok: Boolean(ml), latency_ms: ml ? mlMs : null, models: ml?.models ?? null, fallback: ml ? null : "rules-v1" },
      },
      time: new Date().toISOString(),
    },
  });
});
