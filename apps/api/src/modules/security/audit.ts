import { prisma } from "../../lib/prisma.ts";

/** Append-only record of who did what. Never updated, never deleted by the API. */
export async function audit(merchantId: string, userId: string | null, action: string, target: string, ip: string) {
  await prisma.auditLog.create({ data: { merchantId, userId, action, target, ip } });
}
