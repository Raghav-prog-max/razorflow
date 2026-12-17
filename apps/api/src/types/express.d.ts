import type { RoleKey } from "../generated/prisma/enums.ts";

export interface AuthContext {
  userId: string;
  sessionId: string;
  merchantId: string;
  role: RoleKey;
  name: string;
  email: string;
}

declare module "express-serve-static-core" {
  interface Request {
    /** Set by `requestContext`: echoed as X-Request-Id and in every error body. */
    id: string;
    /** TEST or LIVE, from the X-Environment header; data never crosses between them. */
    environment: "TEST" | "LIVE";
    /** Set by `requireAuth`. */
    auth?: AuthContext;
  }
}
