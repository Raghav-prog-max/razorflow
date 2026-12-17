import { Router } from "express";
import { requirePermission, scope } from "../../middleware/auth.ts";
import { input, validate } from "../../middleware/validate.ts";
import { audit } from "../security/audit.ts";
import { type CreateBody, type ListQuery, createBody, listQuery, refundBody } from "./schemas.ts";
import * as payments from "./service.ts";
import type { z } from "zod";

export const paymentRoutes = Router();

paymentRoutes.get("/", requirePermission("payments:read"), validate("query", listQuery), async (req, res) => {
  const result = await payments.list(scope(req), input<ListQuery>(res, "query"));
  res.json({ data: result.data, meta: { next_cursor: result.next_cursor, total: result.total } });
});

paymentRoutes.get("/:id", requirePermission("payments:read"), async (req, res) => {
  res.json({ data: await payments.detail(scope(req), String(req.params.id)) });
});

paymentRoutes.post("/", requirePermission("payments:write"), validate("body", createBody), async (req, res) => {
  const key = req.get("idempotency-key");
  const { payment, replayed } = await payments.create(scope(req), input<CreateBody>(res, "body"), key?.slice(0, 64));
  if (!replayed) await audit(req.auth!.merchantId, req.auth!.userId, "payment.created", payment.id, req.ip ?? "");
  res.setHeader("Idempotent-Replayed", String(replayed));
  res.status(replayed ? 200 : 201).json({ data: payment });
});

paymentRoutes.post("/:id/capture", requirePermission("payments:write"), async (req, res) => {
  const payment = await payments.capture(scope(req), String(req.params.id));
  await audit(req.auth!.merchantId, req.auth!.userId, "payment.captured", payment.id, req.ip ?? "");
  res.json({ data: payment });
});

paymentRoutes.post("/:id/refunds", requirePermission("refunds:write"), validate("body", refundBody), async (req, res) => {
  const { amount, reason } = input<z.infer<typeof refundBody>>(res, "body");
  const refund = await payments.refund(scope(req), String(req.params.id), amount, reason);
  await audit(req.auth!.merchantId, req.auth!.userId, "refund.created", refund.id, req.ip ?? "");
  res.status(201).json({ data: refund });
});
