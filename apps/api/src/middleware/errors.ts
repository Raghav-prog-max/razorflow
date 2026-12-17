import type { NextFunction, Request, Response } from "express";
import { AppError } from "../lib/errors.ts";
import { log } from "../lib/logger.ts";

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: { code: "NOT_FOUND", message: `No route for ${req.method} ${req.path}.`, request_id: req.id } });
}

// Express recognises an error handler by its four parameters.
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details, request_id: req.id } });
    return;
  }
  if (err instanceof SyntaxError && "body" in err) {
    res.status(400).json({ error: { code: "BAD_JSON", message: "The request body is not valid JSON.", request_id: req.id } });
    return;
  }
  log.error("unhandled", { id: req.id, path: req.path, err: err instanceof Error ? err.stack : String(err) });
  // Never leak internals: the request id is what support needs to find the log line.
  res.status(500).json({ error: { code: "INTERNAL", message: "Something went wrong on our side.", request_id: req.id } });
}
