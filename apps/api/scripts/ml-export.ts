/**
 * Writes the risk model's training set: one row per decided LIVE payment, with the
 * features the API computed at payment time and the chargeback label.
 *
 * Labels need time to arrive (chargebacks land 2–8 weeks after capture), so a row
 * is marked `mature` only when it is old enough for its label to be final.
 * Blocked payments have no label — they never reached the cardholder — and are
 * left out; the model card says so.
 *
 *   npm run ml:export   → services/ml/data/training.csv
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DEMO_MERCHANT_ID } from "../src/domain/demo.ts";
import { FEATURE_NAMES } from "../src/domain/risk-features.ts";
import { prisma } from "../src/lib/prisma.ts";

const MATURITY_DAYS = 60;
const out = resolve(import.meta.dirname, "../../../services/ml/data/training.csv");

interface Row {
  id: string;
  createdAt: Date;
  features: Record<string, number> | null;
  rules_score: number | null;
  chargeback: boolean;
  amount: number;
}

async function main() {
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT p.id, p."createdAt", p.metadata->'features' AS features, r.score AS rules_score,
           (p."chargebackAt" IS NOT NULL) AS chargeback, p.amount
    FROM "Payment" p JOIN "RiskAssessment" r ON r."paymentId" = p.id
    WHERE p."merchantId" = ${DEMO_MERCHANT_ID} AND p.environment = 'LIVE'
      AND p."capturedAt" IS NOT NULL AND r."modelVersion" = 'rules-v1'
    ORDER BY p."createdAt"`;
  const cutoff = Date.now() - MATURITY_DAYS * 86_400_000;
  const header = ["payment_id", "created_at", ...FEATURE_NAMES, "rules_score", "amount", "label", "mature"];
  const lines = [header.join(",")];
  let mature = 0;
  let positives = 0;
  for (const r of rows) {
    if (!r.features) continue;
    const isMature = r.createdAt.getTime() < cutoff;
    if (isMature) {
      mature++;
      if (r.chargeback) positives++;
    }
    lines.push([
      r.id, r.createdAt.toISOString(), ...FEATURE_NAMES.map((f) => r.features![f] ?? 0), r.rules_score ?? 0, r.amount,
      r.chargeback ? 1 : 0, isMature ? 1 : 0,
    ].join(","));
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, lines.join("\n") + "\n");
  console.log(`${rows.length} rows (${mature} mature, ${positives} chargebacks among them) → ${out}`);
}

main().finally(() => prisma.$disconnect());
