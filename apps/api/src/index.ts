import { createApp } from "./app.ts";
import { env } from "./config/env.ts";
import { startDemoTicker } from "./demo/ticker.ts";
import { log } from "./lib/logger.ts";
import { prisma } from "./lib/prisma.ts";

const server = createApp().listen(env.PORT, () => log.info("api listening", { port: env.PORT, env: env.NODE_ENV }));
const stopTicker = startDemoTicker(env.DEMO_TICK_SECONDS, env.DEMO_MAX_PAYMENTS);

// On free hosting the ML service sleeps when idle. Waking it as the API starts means
// the first payments after a cold start are scored by the model, not the fallback rules.
fetch(`${env.ML_URL}/health`, { signal: AbortSignal.timeout(90_000) })
  .then((r) => log.info("ml service reachable", { status: r.status }))
  .catch(() => log.warn("ml service not reachable yet; scoring falls back to rules until it is"));

// Finish in-flight requests, then release the pool: no half-written payments on deploy.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    log.info("shutting down", { signal });
    stopTicker();
    server.close(() => void prisma.$disconnect().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
