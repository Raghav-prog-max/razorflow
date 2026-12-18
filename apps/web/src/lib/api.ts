"use client";

import { useEnvironment } from "@/stores/environment";

/** The shape every API error has; `request_id` is what support needs. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: { field: string; message: string }[],
    readonly requestId?: string,
  ) {
    super(message);
  }
}

export interface Envelope<T, M = Record<string, unknown>> {
  data: T;
  meta?: M;
}

type Options = { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal; environment?: "TEST" | "LIVE" };

/** Same-origin fetch to the API (Next rewrites /api/*), with the environment header. */
export async function api<T, M = Record<string, unknown>>(path: string, opts: Options = {}): Promise<Envelope<T, M>> {
  const environment = opts.environment ?? useEnvironment.getState().environment;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
      credentials: "same-origin",
      headers: {
        "x-environment": environment,
        ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
        ...opts.headers,
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "NETWORK", "Can't reach RazorFlow. Check your connection and try again.");
  }
  const text = await res.text();
  const json = text ? (JSON.parse(text) as Envelope<T, M> & { error?: { code: string; message: string; details?: { field: string; message: string }[]; request_id?: string } }) : ({} as never);
  if (!res.ok) {
    const e = json.error;
    // A session that expires or is ended elsewhere: explain, then offer sign-in back to this page.
    if (res.status === 401 && typeof window !== "undefined" && (!path.startsWith("/auth/") || path === "/auth/me")) {
      // A full navigation on purpose: it drops every cached response from the ended session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/401?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    }
    throw new ApiError(res.status, e?.code ?? "HTTP_" + res.status, e?.message ?? `Request failed (${res.status}).`, e?.details, e?.request_id ?? res.headers.get("x-request-id") ?? undefined);
  }
  return json;
}

/** A unique Idempotency-Key per user action: retries of the same click reuse it. */
export const idempotencyKey = () => `idem_${crypto.randomUUID().replace(/-/g, "")}`;
