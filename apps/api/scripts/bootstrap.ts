/**
 * First-run setup for a fresh database (used by docker compose's `setup` service):
 * seeds the demo world only when the database is empty, then exports the ML
 * training set. Safe to run on every `docker compose up`.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { prisma } from "../src/lib/prisma.ts";

// tsx's CLI run by this same Node binary: no shell, no npx lookup, same on every OS.
const tsx = fileURLToPath(import.meta.resolve("tsx/cli"));
const run = (script: string) => execFileSync(process.execPath, [tsx, script], { stdio: "inherit" });

const merchants = await prisma.merchant.count();
await prisma.$disconnect();
if (merchants === 0) {
  console.log("Empty database: seeding the demo world (a year of payments; a minute or two).");
  run("prisma/seed.ts");
} else {
  console.log(`Database already has ${merchants} merchant(s); not reseeding.`);
}
run("scripts/ml-export.ts");
