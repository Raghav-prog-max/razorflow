"use client";

import { useEffect } from "react";

/**
 * The API runs on free hosting that sleeps after 15 idle minutes. Pinging it as soon
 * as a visitor lands means it is usually awake by the time they open the demo.
 */
export function WakeApi() {
  useEffect(() => { fetch("/api/health", { cache: "no-store" }).catch(() => {}); }, []);
  return null;
}
