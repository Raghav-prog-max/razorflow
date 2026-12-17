import type { Prisma } from "../../generated/prisma/client.ts";
import { makeId, Rng } from "../../domain/rng.ts";

type Tx = Prisma.TransactionClient;
const rng = new Rng(Date.now() & 0xffffffff);

/**
 * Appends to the balance ledger. A transaction-scoped advisory lock per merchant
 * and environment serialises writers, so two captures at once cannot both read
 * the same "last balance" and fork the running total.
 */
export async function appendLedger(
  tx: Tx,
  scope: { merchantId: string; environment: "TEST" | "LIVE" },
  rows: { type: "PAYMENT" | "FEE" | "REFUND" | "SETTLEMENT" | "PAYOUT"; amount: number; paymentId?: string; description: string }[],
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${scope.merchantId}:${scope.environment}`}))`;
  const last = await tx.transaction.findFirst({
    where: scope,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { balance: true, createdAt: true },
  });
  let balance = last?.balance ?? 0;
  // Strictly increasing timestamps: ids are random, so time alone must order the rows.
  let t = Math.max(Date.now(), (last?.createdAt.getTime() ?? 0) + 1);
  for (const row of rows) {
    balance += row.amount;
    await tx.transaction.create({
      data: {
        id: makeId("txn", rng, 12), ...scope, type: row.type, amount: row.amount, balance,
        paymentId: row.paymentId ?? null, description: row.description, createdAt: new Date(t++),
      },
    });
  }
  return balance;
}
