import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.ts";
import { scope } from "../../middleware/auth.ts";
import { input, validate } from "../../middleware/validate.ts";

export const searchRoutes = Router();

const query = z.object({ q: z.string().trim().min(2).max(80) });

/**
 * Command-palette search across entities. Ids are matched by prefix (they are
 * what people paste), names by substring. Each entity is capped so one type
 * cannot crowd out the rest.
 */
searchRoutes.get("/", validate("query", query), async (req, res) => {
  const { q } = input<z.infer<typeof query>>(res, "query");
  const s = scope(req);
  const ci = "insensitive" as const;
  const [payments, customers, invoices, payouts, links] = await Promise.all([
    prisma.payment.findMany({
      where: { ...s, OR: [{ id: { startsWith: q, mode: ci } }, { orderId: { startsWith: q, mode: ci } }] },
      take: 5, orderBy: { createdAt: "desc" }, select: { id: true, amount: true, status: true, methodType: true, createdAt: true, customer: { select: { name: true } } },
    }),
    prisma.customer.findMany({
      where: { ...s, OR: [{ id: { startsWith: q, mode: ci } }, { name: { contains: q, mode: ci } }, { email: { contains: q, mode: ci } }] },
      take: 5, select: { id: true, name: true, email: true, city: true },
    }),
    prisma.invoice.findMany({
      where: { ...s, OR: [{ id: { startsWith: q, mode: ci } }, { number: { contains: q, mode: ci } }] },
      take: 4, select: { id: true, number: true, total: true, status: true, customer: { select: { name: true } } },
    }),
    prisma.payout.findMany({
      where: { ...s, OR: [{ id: { startsWith: q, mode: ci } }, { utr: { startsWith: q } }, { recipientName: { contains: q, mode: ci } }] },
      take: 4, orderBy: { createdAt: "desc" }, select: { id: true, amount: true, status: true, recipientName: true, createdAt: true },
    }),
    prisma.paymentLink.findMany({
      where: { ...s, OR: [{ id: { startsWith: q, mode: ci } }, { shortUrl: { contains: q } }] },
      take: 3, select: { id: true, amount: true, status: true, shortUrl: true },
    }),
  ]);
  res.json({ data: { payments, customers, invoices, payouts, links } });
});
