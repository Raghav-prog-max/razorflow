import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { log } from "../lib/logger.ts";
import { badRequest } from "../lib/errors.ts";

/** Request id, environment and an access-log line with latency for every request. */
export function requestContext(req: Request, res: Response, next: NextFunction) {
  const incoming = req.get("x-request-id");
  req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : `req_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  res.setHeader("X-Request-Id", req.id);
  const environment = (req.get("x-environment") ?? "LIVE").toUpperCase();
  req.environment = environment === "TEST" ? "TEST" : "LIVE";
  const started = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    log.info("request", {
      id: req.id, method: req.method, path: req.originalUrl.split("?")[0], status: res.statusCode,
      ms: Math.round(ms * 10) / 10, env: req.environment, user: req.auth?.userId,
    });
  });
  next();
}

/**
 * CSRF guard. The session cookie is SameSite=Lax, and every state-changing request
 * must be JSON: a cross-site HTML form cannot send `application/json`, and a
 * script that tries triggers a CORS preflight this API refuses for other origins.
 */
export function requireJsonForWrites(req: Request, _res: Response, next: NextFunction) {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && !req.is("application/json") && req.get("content-length") !== "0") {
    return next(badRequest("Send state-changing requests as application/json."));
  }
  next();
}
