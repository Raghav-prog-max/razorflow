import { defineConfig } from "prisma/config";

try {
  process.loadEnvFile(".env");
} catch {
  // no .env: rely on the real environment (CI, containers)
}

// Prisma 7 reads the connection string here rather than from schema.prisma.
// `generate` needs no database, so a placeholder keeps it working before .env exists.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  datasource: {
    url: process.env.DATABASE_URL ?? "postgresql://placeholder@localhost:5432/placeholder",
  },
});
