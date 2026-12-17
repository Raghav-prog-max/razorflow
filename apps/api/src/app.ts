import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Router } from "express";
import helmet from "helmet";
import { env } from "./config/env.ts";
import { requireAuth } from "./middleware/auth.ts";
import { requestContext, requireJsonForWrites } from "./middleware/context.ts";
import { errorHandler, notFoundHandler } from "./middleware/errors.ts";
import { analyticsRoutes } from "./modules/analytics/routes.ts";
import { authRoutes } from "./modules/auth/routes.ts";
import { billingRoutes } from "./modules/billing/routes.ts";
import { customerRoutes } from "./modules/customers/routes.ts";
import { developerRoutes } from "./modules/developer/routes.ts";
import { intelligenceRoutes } from "./modules/intelligence/routes.ts";
import { paymentRoutes } from "./modules/payments/routes.ts";
import { payoutRoutes } from "./modules/payouts/routes.ts";
import { riskRoutes } from "./modules/risk/routes.ts";
import { searchRoutes } from "./modules/search/routes.ts";
import { securityRoutes } from "./modules/security/routes.ts";
import { healthRoutes } from "./modules/health/routes.ts";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // one hop: the platform's load balancer
  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN.split(","), credentials: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(requestContext);
  app.use(requireJsonForWrites);

  const api = Router();
  api.use("/health", healthRoutes);
  api.use("/auth", authRoutes);
  // Everything below needs a session.
  api.use(requireAuth);
  api.use("/payments", paymentRoutes);
  api.use("/customers", customerRoutes);
  api.use("/payouts", payoutRoutes);
  api.use("/risk", riskRoutes);
  api.use("/analytics", analyticsRoutes);
  api.use("/intelligence", intelligenceRoutes);
  api.use("/developer", developerRoutes);
  api.use("/security", securityRoutes);
  api.use("/search", searchRoutes);
  api.use("/", billingRoutes); // /links, /invoices, /subscriptions, /refunds, /orders
  app.use("/api", api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
