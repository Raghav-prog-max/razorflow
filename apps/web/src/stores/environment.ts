"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Environment = "TEST" | "LIVE";

interface EnvironmentState {
  environment: Environment;
  setEnvironment: (e: Environment) => void;
}

/** TEST or LIVE: sent on every request as X-Environment; the server keeps the data apart. */
export const useEnvironment = create<EnvironmentState>()(
  persist((set) => ({ environment: "LIVE", setEnvironment: (environment) => set({ environment }) }), { name: "rf-environment" }),
);
