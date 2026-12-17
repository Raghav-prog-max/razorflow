"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { useEnvironment } from "@/stores/environment";

/** A small shared cache so revisiting a page renders instantly, then revalidates. */
const cache = new Map<string, { data: unknown; meta: unknown; at: number }>();

interface Result<T, M> {
  data: T | undefined;
  meta: M | undefined;
  error: ApiError | undefined;
  loading: boolean;
  /** True while refetching data that is already on screen. */
  refreshing: boolean;
  reload: () => Promise<void>;
  mutate: (fn: (d: T | undefined) => T | undefined) => void;
}

/**
 * GET with stale-while-revalidate, keyed by path and environment. `null` skips.
 * Switching TEST/LIVE changes the key, so data never bleeds across environments.
 */
export function useApi<T, M = Record<string, unknown>>(path: string | null, opts: { refreshMs?: number } = {}): Result<T, M> {
  const environment = useEnvironment((s) => s.environment);
  const key = path ? `${environment}:${path}` : null;
  const cached = key ? cache.get(key) : undefined;
  const [state, setState] = useState<{ data?: T; meta?: M; error?: ApiError; loading: boolean; refreshing: boolean; key: string | null }>({
    data: cached?.data as T | undefined, meta: cached?.meta as M | undefined, loading: !cached && Boolean(key), refreshing: false, key,
  });
  const live = useRef(true);

  // Reset synchronously when the key changes, so stale data from another key never shows.
  if (state.key !== key) {
    const c = key ? cache.get(key) : undefined;
    setState({ data: c?.data as T | undefined, meta: c?.meta as M | undefined, loading: !c && Boolean(key), refreshing: false, key });
  }

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!path || !key) return;
    setState((s) => ({ ...s, refreshing: Boolean(s.data), loading: !s.data }));
    try {
      const res = await api<T, M>(path, { signal, environment });
      cache.set(key, { data: res.data, meta: res.meta, at: Date.now() });
      if (live.current) setState({ data: res.data, meta: res.meta as M, loading: false, refreshing: false, key });
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      if (live.current) setState((s) => ({ ...s, error: err as ApiError, loading: false, refreshing: false }));
    }
  }, [path, key, environment]);

  useEffect(() => {
    live.current = true;
    const ctrl = new AbortController();
    void load(ctrl.signal);
    let timer: ReturnType<typeof setInterval> | undefined;
    if (opts.refreshMs) {
      timer = setInterval(() => {
        if (document.visibilityState === "visible") void load();
      }, opts.refreshMs);
    }
    return () => {
      live.current = false;
      ctrl.abort();
      if (timer) clearInterval(timer);
    };
  }, [load, opts.refreshMs]);

  const mutate = useCallback((fn: (d: T | undefined) => T | undefined) => {
    setState((s) => {
      const data = fn(s.data);
      if (key) cache.set(key, { data, meta: s.meta, at: Date.now() });
      return { ...s, data };
    });
  }, [key]);

  return { data: state.data, meta: state.meta, error: state.error, loading: state.loading, refreshing: state.refreshing, reload: () => load(), mutate };
}

export function invalidate(prefix: string) {
  for (const k of cache.keys()) if (k.split(":").slice(1).join(":").startsWith(prefix)) cache.delete(k);
}
