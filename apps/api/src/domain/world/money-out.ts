import type { Prisma } from "../../generated/prisma/client.ts";
import { BANKS, VENDORS } from "../reference.ts";
import { makeId } from "../rng.ts";
import { type Ctx, DAY_MS, addMs, hours, istMidnight } from "./context.ts";
import type { Outcome } from "./payments.ts";
import type { Person } from "./people.ts";

const REFUND_REASONS = [
  "Item arrived damaged", "Size or colour not as expected", "Order cancelled before dispatch",
  "Duplicate payment", "Delivery delayed beyond promise",
];

/** Refunds for some captured sales, and T+2 settlement of everything captured. */
export function refundsAndSettlements(ctx: Ctx, outcomes: Outcome[]) {
  const r = ctx.rng;
  const refunds: Prisma.RefundCreateManyInput[] = [];
  const settlementIds = new Map<string, string>();
  for (const { spec, payment } of outcomes) {
    if (payment.status !== "CAPTURED" || !payment.capturedAt) continue;
    const captured = new Date(payment.capturedAt);
    // T+2: settled at 11:00 IST two days after capture.
    const settleDay = istMidnight(captured, -2);
    const settledAt = addMs(settleDay, hours(11));
    if (settledAt <= ctx.now) {
      const key = settleDay.toISOString().slice(0, 10);
      if (!settlementIds.has(key)) settlementIds.set(key, makeId("setl", r, 10));
      payment.settlementId = settlementIds.get(key)!;
      payment.settledAt = settledAt;
    }
    if (spec.fraud || payment.invoiceId || payment.subscriptionId) continue;
    const age = ctx.now.getTime() - captured.getTime();
    if (age > 2 * DAY_MS && r.chance(0.022)) {
      const full = r.chance(0.75);
      const at = addMs(captured, r.int(1, Math.min(20, Math.floor(age / DAY_MS))) * DAY_MS);
      refunds.push({
        id: makeId("rfnd", r, 10), paymentId: String(payment.id),
        amount: full ? Number(payment.amount) : Math.round(Number(payment.amount) * r.pick([0.25, 0.4, 0.5])),
        reason: r.pick(REFUND_REASONS),
        status: ctx.now.getTime() - at.getTime() < hours(24) ? "PENDING" : "PROCESSED",
        createdAt: at,
      });
      if (full) payment.status = "REFUNDED";
    }
  }
  return { refunds };
}

function utr(ctx: Ctx, mode: string, bankIfsc: string, at: Date): string {
  const r = ctx.rng;
  if (mode === "IMPS" || mode === "UPI") return String(r.int(100000, 999999)) + String(r.int(100000, 999999));
  const yy = String(at.getUTCFullYear()).slice(2);
  const ddd = String(Math.floor((at.getTime() - Date.UTC(at.getUTCFullYear(), 0, 1)) / DAY_MS) + 1).padStart(3, "0");
  return `${bankIfsc}${mode === "RTGS" ? "R" : "N"}${yy}${ddd}${String(r.int(10_000_000, 99_999_999))}`;
}

/** Weekly seller settlements from the marketplace, plus vendor and logistics bills. */
export function payouts(ctx: Ctx, sellers: Person[]) {
  const r = ctx.rng;
  const rows: Prisma.PayoutCreateManyInput[] = [];
  const weeks = Math.ceil(ctx.days / 7);
  const push = (recipient: string, amount: number, purpose: string, at: Date, scheduled = false) => {
    const bank = r.weighted(BANKS);
    const mode = amount >= 2_00_000_00 ? "RTGS" : r.chance(0.18) ? "UPI" : r.chance(0.6) ? "IMPS" : "NEFT";
    const age = ctx.now.getTime() - at.getTime();
    let status: Prisma.PayoutCreateManyInput["status"] = "PROCESSED";
    let failureReason: string | null = null;
    if (scheduled) status = "QUEUED";
    else if (age < hours(1)) status = r.chance(0.5) ? "QUEUED" : "PROCESSING";
    else if (age < hours(6) && mode === "NEFT" && r.chance(0.4)) status = "PROCESSING";
    else if (r.chance(0.016)) {
      status = "FAILED";
      failureReason = r.pick(["Beneficiary account closed", "Invalid IFSC", "Beneficiary bank offline", "Account name mismatch"]);
    }
    const processedAt = status === "PROCESSED" ? addMs(at, mode === "NEFT" ? hours(r.int(1, 3)) : r.int(4_000, 40_000)) : null;
    rows.push({
      id: makeId("pout", r, 10), merchantId: ctx.merchantId, environment: ctx.environment, recipientName: recipient,
      accountLabel: mode === "UPI" ? `${recipient.split(" ")[0]!.toLowerCase()}@${bank.upi}` : `${bank.name} •• ${r.int(1000, 9999)}`,
      ifsc: mode === "UPI" ? null : `${bank.ifsc}0${String(r.int(0, 99999)).padStart(6, "0")}`,
      mode, amount, purpose, status, failureReason,
      utr: processedAt ? utr(ctx, mode, bank.ifsc, processedAt) : null,
      scheduledFor: scheduled ? at : null, createdAt: scheduled ? addMs(ctx.now, -hours(r.int(1, 30))) : at,
      processedAt,
    });
  };
  for (let w = weeks; w >= 0; w--) {
    // Every Tuesday, 10:00 IST: sellers receive the week's sales minus commission.
    const tuesday = addMs(istMidnight(ctx.now, w * 7 + ((new Date(ctx.now.getTime() + 19_800_000).getUTCDay() + 5) % 7)), hours(10));
    if (tuesday > ctx.now) continue;
    for (const seller of sellers) {
      if ((seller.row.createdAt as Date) > tuesday || !r.chance(0.55)) continue;
      push(String(seller.row.name), Math.round(r.logNormal(42_000, 0.8)) * 100, "vendor_payment", addMs(tuesday, r.int(0, 900_000)));
    }
    for (const vendor of VENDORS) {
      if (r.chance(0.35)) push(vendor, Math.round(r.logNormal(85_000, 0.6)) * 100, "vendor_payment", addMs(tuesday, hours(r.int(1, 7))));
    }
    if (r.chance(0.5)) push("Customer cashback pool", Math.round(r.logNormal(18_000, 0.4)) * 100, "cashback", addMs(tuesday, hours(5)));
  }
  // Next Tuesday's run is already scheduled.
  for (const seller of sellers.slice(0, Math.max(3, Math.round(sellers.length * 0.08)))) {
    push(String(seller.row.name), Math.round(r.logNormal(40_000, 0.7)) * 100, "vendor_payment", addMs(ctx.now, hours(r.int(20, 120))), true);
  }
  return rows;
}

/** The balance ledger: append-only, one row per movement, with a running balance. */
export function ledger(ctx: Ctx, outcomes: Outcome[], refunds: Prisma.RefundCreateManyInput[]) {
  const r = ctx.rng;
  const events: { at: Date; type: Prisma.TransactionCreateManyInput["type"]; amount: number; paymentId: string | null; description: string }[] = [];
  const settlements = new Map<string, { at: Date; amount: number }>();
  for (const { payment } of outcomes) {
    if (!payment.capturedAt) continue;
    const at = new Date(payment.capturedAt);
    const id = String(payment.id);
    events.push({ at, type: "PAYMENT", amount: Number(payment.amount), paymentId: id, description: `Payment ${id}` });
    const fee = Number(payment.fee) + Number(payment.tax);
    if (fee) events.push({ at, type: "FEE", amount: -fee, paymentId: id, description: `Fee + GST on ${id}` });
    if (payment.settlementId && payment.settledAt) {
      const s = settlements.get(payment.settlementId) ?? { at: new Date(payment.settledAt), amount: 0 };
      s.amount += Number(payment.amount) - fee;
      settlements.set(payment.settlementId, s);
    }
  }
  // A refund is paid from the balance and netted off the next settlement, as a gateway does.
  const ordered = [...settlements.values()].sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const rf of refunds) {
    if (rf.status !== "PROCESSED") continue;
    const at = new Date(rf.createdAt);
    events.push({ at, type: "REFUND", amount: -rf.amount, paymentId: rf.paymentId, description: `Refund ${rf.id}` });
    const next = ordered.find((s) => s.at >= at);
    if (next) next.amount -= rf.amount;
  }
  for (const [id, s] of settlements) {
    events.push({ at: s.at, type: "SETTLEMENT", amount: -s.amount, paymentId: null, description: `Settlement ${id} to HDFC •• 7731` });
  }
  events.sort((a, b) => a.at.getTime() - b.at.getTime());
  let balance = 0;
  let last = 0;
  return events.map((e) => {
    balance += e.amount;
    // Strictly increasing timestamps keep (createdAt, id) ordering equal to ledger order.
    const t = Math.max(e.at.getTime(), last + 1);
    last = t;
    return {
      id: makeId("txn", r, 12), merchantId: ctx.merchantId, environment: ctx.environment, type: e.type,
      paymentId: e.paymentId, amount: e.amount, balance, description: e.description, createdAt: new Date(t),
    } satisfies Prisma.TransactionCreateManyInput;
  });
}
