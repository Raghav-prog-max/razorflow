import { z } from "zod";
import { badRequest } from "./errors.ts";

/**
 * Keyset pagination on (createdAt desc, id desc). Offsets drift while new payments
 * arrive; a cursor keeps "next page" stable on a live feed.
 */
export interface Cursor {
  t: string;
  id: string;
}

export const pageQuery = {
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
};

export function decodeCursor(cursor?: string): Cursor | undefined {
  if (!cursor) return undefined;
  try {
    const c = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Cursor;
    if (typeof c.t !== "string" || typeof c.id !== "string" || Number.isNaN(Date.parse(c.t))) throw new Error();
    return c;
  } catch {
    throw badRequest("Invalid cursor.");
  }
}

export function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(JSON.stringify({ t: row.createdAt.toISOString(), id: row.id })).toString("base64url");
}

/** Prisma `where` fragment for rows strictly after the cursor in (createdAt desc, id desc). */
export function afterCursor(c?: Cursor) {
  if (!c) return {};
  const t = new Date(c.t);
  return { OR: [{ createdAt: { lt: t } }, { createdAt: t, id: { lt: c.id } }] };
}

/** Fetches limit+1 rows to know whether there is a next page without a count. */
export function page<T extends { createdAt: Date; id: string }>(rows: T[], limit: number) {
  const more = rows.length > limit;
  const data = more ? rows.slice(0, limit) : rows;
  return { data, next_cursor: more ? encodeCursor(data[data.length - 1]!) : null };
}
