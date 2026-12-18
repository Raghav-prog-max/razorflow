"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type ApiError } from "@/lib/api";
import { useEnvironment } from "@/stores/environment";

type PageMeta<M> = M & { next_cursor?: string | null };
interface State<T, M> { key: string | null; rows: T[]; meta?: M; cursor: string | null; error: ApiError | null }

/**
 * A cursor-paginated list: first page on load (or when the path changes), then "Load more".
 * `loading` is derived from which request's result is on screen, so a new path shows a
 * skeleton at once without setting state inside the effect.
 */
export function useList<T, M = Record<string, unknown>>(path: string | null) {
  const environment = useEnvironment((s) => s.environment);
  const key = path ? `${environment}:${path}` : null;
  const [state, setState] = useState<State<T, M>>({ key: null, rows: [], cursor: null, error: null });
  const [more, setMore] = useState(false);

  const fetchFirst = useCallback(() => api<T[], PageMeta<M>>(path!, { environment }), [path, environment]);
  const settle = useCallback((k: string | null) => ({
    ok: (res: { data: T[]; meta?: PageMeta<M> }) => setState({ key: k, rows: res.data, meta: res.meta, cursor: res.meta?.next_cursor ?? null, error: null }),
    fail: (e: unknown) => setState((s) => ({ ...s, key: k, error: e as ApiError })),
  }), []);

  useEffect(() => {
    if (!path) return;
    let live = true;
    const { ok, fail } = settle(key);
    fetchFirst().then((r) => live && ok(r), (e) => live && fail(e));
    return () => { live = false; };
  }, [path, key, fetchFirst, settle]);

  /**
   * Refetches the first page; awaitable. After an error it shows the skeleton again;
   * otherwise the current rows stay up until the fresh page replaces them.
   */
  const reload = useCallback(async () => {
    if (!path) return;
    setState((s) => (s.error ? { ...s, key: null, error: null } : s));
    const { ok, fail } = settle(key);
    await fetchFirst().then(ok, fail);
  }, [path, key, fetchFirst, settle]);

  const loadMore = useCallback(async () => {
    if (!path || !state.cursor) return;
    setMore(true);
    try {
      const sep = path.includes("?") ? "&" : "?";
      const res = await api<T[], PageMeta<M>>(`${path}${sep}cursor=${encodeURIComponent(state.cursor)}`, { environment });
      setState((s) => ({ ...s, rows: [...s.rows, ...res.data], cursor: res.meta?.next_cursor ?? null }));
    } catch (e) { setState((s) => ({ ...s, error: e as ApiError })); }
    finally { setMore(false); }
  }, [path, state.cursor, environment]);

  const setRows = useCallback((fn: (rows: T[]) => T[]) => setState((s) => ({ ...s, rows: fn(s.rows) })), []);
  const current = state.key === key;

  return {
    rows: current ? state.rows : [], setRows, meta: current ? state.meta : undefined,
    loading: Boolean(path) && !current, error: current ? state.error : null,
    reload, loadMore, hasMore: current && Boolean(state.cursor), loadingMore: more,
  };
}
