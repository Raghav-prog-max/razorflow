import { z } from "zod";
import { pageQuery } from "../../lib/pagination.ts";

const method = z.enum(["UPI", "CARD", "NETBANKING", "WALLET"]);
const status = z.enum(["CREATED", "AUTHORIZED", "CAPTURED", "FAILED", "REFUNDED"]);
const csv = <T extends z.ZodTypeAny>(item: T) =>
  z.preprocess((v) => (typeof v === "string" && v ? v.split(",") : undefined), z.array(item).optional());

export const listQuery = z.object({
  ...pageQuery,
  status: csv(status),
  method: csv(method),
  risk: csv(z.enum(["LOW", "MEDIUM", "HIGH"])),
  q: z.string().trim().max(80).optional(),
  customer: z.string().max(40).optional(),
  min: z.coerce.number().int().min(0).optional(),
  max: z.coerce.number().int().min(0).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export type ListQuery = z.infer<typeof listQuery>;

/** Amounts are integer paise, like every money field in this API. ₹1 minimum, ₹5 lakh maximum. */
export const createBody = z.object({
  amount: z.number().int().min(100).max(5_00_000_00),
  currency: z.literal("INR").default("INR"),
  customer_id: z.string().min(4).max(40),
  method: method,
  description: z.string().trim().min(1).max(140),
  capture: z.enum(["automatic", "manual"]).default("automatic"),
  metadata: z.record(z.string().max(40), z.string().max(200)).refine((m) => Object.keys(m).length <= 20, "At most 20 metadata keys.").default({}),
});
export type CreateBody = z.infer<typeof createBody>;

export const refundBody = z.object({
  amount: z.number().int().min(100).optional(),
  reason: z.string().trim().min(3).max(140),
});
