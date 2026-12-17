"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useApi } from "@/hooks/use-api";
import { useEnvironment } from "@/stores/environment";
import { Logo } from "@/components/brand";
import { ErrorState } from "@/components/ui/states";

export type Role = "OWNER" | "ADMIN" | "DEVELOPER" | "FINANCE" | "SUPPORT" | "VIEWER";

export interface Me {
  user: { id: string; name: string; email: string; role: Role };
  merchant: { id: string; name: string; legalName: string; gstin: string | null };
  permissions: { TEST: string[]; LIVE: string[] };
  demo: boolean;
}

const Ctx = createContext<Me | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const { data, error, reload } = useApi<Me>("/auth/me");
  if (error) return <div className="grid min-h-dvh place-items-center"><ErrorState error={error} retry={reload} /></div>;
  if (!data) {
    return (
      <div className="grid min-h-dvh place-items-center" aria-busy="true">
        <div className="animate-pulse"><Logo /></div>
      </div>
    );
  }
  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}

export function useMe(): Me {
  const me = useContext(Ctx);
  if (!me) throw new Error("useMe outside SessionProvider");
  return me;
}

/** Whether the signed-in role may do this in the current environment. Mirrors the server's check. */
export function useCan(permission: string): boolean {
  const me = useMe();
  const env = useEnvironment((s) => s.environment);
  return me.permissions[env].includes(permission);
}
