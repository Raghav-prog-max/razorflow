import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";
import { badRequest } from "../lib/errors.ts";

/** Parses a request part with a schema; handlers read the typed result from `res.locals`. */
export function validate(part: "body" | "query" | "params", schema: ZodType) {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[part]);
    if (!result.success) {
      return next(badRequest("Some fields are invalid.", result.error.issues.map((i) => ({
        field: i.path.join("."), message: i.message,
      }))));
    }
    res.locals[part] = result.data;
    next();
  };
}

export function input<T>(res: Response, part: "body" | "query" | "params"): T {
  return res.locals[part] as T;
}
