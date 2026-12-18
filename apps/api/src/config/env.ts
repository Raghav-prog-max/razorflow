import { z } from "zod";

try {
  process.loadEnvFile(".env");
} catch {
  // No .env file: the real environment (container, CI) provides everything.
}

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  ML_URL: z.string().url().default("http://127.0.0.1:8020"),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  /** Seconds between simulated demo payments; 0 turns the ticker off. */
  DEMO_TICK_SECONDS: z.coerce.number().int().min(0).default(12),
  /** The ticker pauses once the demo merchant has this many payments (0: no cap). Keeps a free database from filling up. */
  DEMO_MAX_PAYMENTS: z.coerce.number().int().min(0).default(0),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Fail at boot with every problem listed, not at the first request that needs a value.
  console.error("Invalid environment:\n" + parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n"));
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";
