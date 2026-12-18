import { Router } from "express";
import { z } from "zod";
import { Rng, makeId } from "../../domain/rng.ts";
import { badRequest, conflict } from "../../lib/errors.ts";
import { afterCursor, decodeCursor, page, pageQuery } from "../../lib/pagination.ts";
import { prisma } from "../../lib/prisma.ts";
import { requirePermission, scope } from "../../middleware/auth.ts";
import { input, validate } from "../../middleware/validate.ts";
import { audit } from "../security/audit.ts";
import { emit } from "../webhooks/emit.ts";

export const payoutRoutes = Router();
payoutRoutes.use(requirePermission("payouts:read"));
const rng = new Rng((Date.now() ^ 0x9a11) >>> 0);

const listQuery = z.object({ ...pageQuery, status: z.enum(["QUEUED", "PROCESSING", "PROCESSED", "FAILED"]).optional(), q: z.string().trim().max(80).optional() });

payoutRoutes.get("/", validate("query", listQuery), async (req, res) => {
  const q = input<z.infer<typeof listQuery>>(res, "query");
  const s = scope(req);
  const where = {
    ...s, ...(q.status ? { status: q.status } : {}),
    ...(q.q ? { OR: [{ recipientName: { contains: q.q, mode: "insensitive" as const } }, { id: { startsWith: q.q } }, { utr: { startsWith: q.q } }] } : {}),
  };
  const startOfDay = new Date(Date.now() + 19_800_000);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const todayFrom = new Date(startOfDay.getTime() - 19_800_000);
  const [rows, total, byStatus, today] = await Promise.all([
    prisma.payout.findMany({ where: { AND: [where, afterCursor(decodeCursor(q.cursor))] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: q.limit + 1 }),
    prisma.payout.count({ where }),
    prisma.payout.groupBy({ by: ["status"], where: s, _count: true, _sum: { amount: true } }),
    prisma.payout.aggregate({ where: { ...s, createdAt: { gte: todayFrom } }, _count: true, _sum: { amount: true } }),
  ]);
  const p = page(rows, q.limit);
  res.json({
    data: p.data,
    meta: {
      next_cursor: p.next_cursor, total,
      summary: Object.fromEntries(byStatus.map((b) => [b.status, { count: b._count, amount: b._sum.amount ?? 0 }])),
      today: { count: today._count, amount: today._sum.amount ?? 0 },
    },
  });
});

const createBody = z.object({
  recipient_name: z.string().trim().min(2).max(120),
  account: z.discriminatedUnion("type", [
    z.object({ type: z.literal("bank"), last4: z.string().regex(/^\d{4}$/), bank: z.string().min(2).max(40), ifsc: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "IFSC is 4 letters, a zero, then 6 characters.") }),
    z.object({ type: z.literal("vpa"), vpa: z.string().regex(/^[\w.-]{2,64}@[a-z]{2,32}$/i, "Enter a UPI ID like name@bank.") }),
  ]),
  amount: z.number().int().min(100).max(50_00_000_00),
  purpose: z.enum(["vendor_payment", "refund", "salary", "cashback", "payout"]),
  mode: z.enum(["IMPS", "NEFT", "RTGS", "UPI"]),
  scheduled_for: z.coerce.date().optional(),
}).refine((b) => b.mode !== "RTGS" || b.amount >= 2_00_000_00, { message: "RTGS is for ₹2 lakh and above.", path: ["mode"] })
  .refine((b) => (b.mode === "UPI") === (b.account.type === "vpa"), { message: "UPI payouts go to a UPI ID; bank modes to an account.", path: ["mode"] })
  .refine((b) => b.mode !== "UPI" || b.amount <= 1_00_000_00, { message: "UPI payouts are capped at ₹1 lakh.", path: ["amount"] });

/**
 * Creates a payout. Idempotency-Key is required: a retried "Pay" click after a
 * timeout must not pay a vendor twice.
 */
payoutRoutes.post("/", requirePermission("payouts:write"), validate("body", createBody), async (req, res) => {
  const b = input<z.infer<typeof createBody>>(res, "body");
  const s = scope(req);
  const key = req.get("idempotency-key");
  if (!key) throw badRequest("Send an Idempotency-Key header with every payout.");
  const scopedKey = `${s.merchantId}:${key.slice(0, 64)}`;
  const existing = await prisma.payout.findUnique({ where: { idempotencyKey: scopedKey } });
  if (existing) {
    res.setHeader("Idempotent-Replayed", "true");
    return res.json({ data: existing });
  }
  const now = new Date();
  const scheduled = b.scheduled_for && b.scheduled_for > now ? b.scheduled_for : null;
  const payout = await prisma.payout.create({
    data: {
      id: makeId("pout", rng, 10), ...s, recipientName: b.recipient_name,
      accountLabel: b.account.type === "vpa" ? b.account.vpa : `${b.account.bank} •• ${b.account.last4}`,
      ifsc: b.account.type === "bank" ? b.account.ifsc : null, mode: b.mode, amount: b.amount, purpose: b.purpose,
      status: scheduled ? "QUEUED" : "PROCESSING", scheduledFor: scheduled, createdAt: now, idempotencyKey: scopedKey,
    },
  });
  await audit(s.merchantId, req.auth!.userId, "payout.created", `${payout.id} ₹${(b.amount / 100).toFixed(2)} → ${b.recipient_name}`, req.ip ?? "");
  // The simulated bank confirms an instant payout a few seconds later.
  if (!scheduled && b.mode !== "NEFT") {
    setTimeout(async () => {
      const utr = String(rng.int(100000, 999999)) + String(rng.int(100000, 999999));
      const done = await prisma.payout.update({ where: { id: payout.id }, data: { status: "PROCESSED", processedAt: new Date(), utr } });
      await emit(s, "payout.processed", { id: done.id, entity: "payout", amount: done.amount, utr, mode: done.mode, status: "processed" });
    }, 4000).unref();
  }
  res.status(201).json({ data: payout });
});

payoutRoutes.post("/:id/cancel", requirePermission("payouts:write"), async (req, res) => {
  const s = scope(req);
  const r = await prisma.payout.updateMany({ where: { ...s, id: String(req.params.id), status: "QUEUED" }, data: { status: "FAILED", failureReason: "Cancelled before processing" } });
  if (r.count !== 1) throw conflict("Only queued payouts can be cancelled.");
  await audit(s.merchantId, req.auth!.userId, "payout.cancelled", String(req.params.id), req.ip ?? "");
  res.json({ data: await prisma.payout.findUnique({ where: { id: String(req.params.id) } }) });
});
