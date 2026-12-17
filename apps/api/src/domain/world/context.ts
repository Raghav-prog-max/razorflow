import type { Environment } from "../../generated/prisma/enums.ts";
import { Rng } from "../rng.ts";

export const DAY_MS = 86_400_000;
export const IST_OFFSET_MS = 330 * 60_000;

export interface WorldOptions {
  seed: number;
  now: Date;
  /** How many days of history to generate. */
  days: number;
  environment: Environment;
  merchantId: string;
  /** 1 = the full LIVE book (~45k payments a year); TEST uses a small fraction. */
  scale: number;
}

export interface Ctx extends WorldOptions {
  rng: Rng;
}

export function makeCtx(o: WorldOptions): Ctx {
  return { ...o, rng: new Rng(o.seed) };
}

/** UTC instant of IST midnight, `daysAgo` days before `now`'s IST date. */
export function istMidnight(now: Date, daysAgo: number): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const midnightIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
  return new Date(midnightIst - IST_OFFSET_MS - daysAgo * DAY_MS);
}

export function addMs(d: Date, ms: number): Date {
  return new Date(d.getTime() + ms);
}

export const minutes = (n: number) => n * 60_000;
export const hours = (n: number) => n * 3_600_000;
