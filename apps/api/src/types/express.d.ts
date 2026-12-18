import type { RoleKey } from "../generated/prisma/enums.ts";

export interface AuthContext {
  /** Null when the request was made with an API key rather than a dashboard session. */
  userId: string | null;
  sessionId: string | null;
  apiKeyId?: string;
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
