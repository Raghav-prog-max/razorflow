"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type ApiError } from "@/lib/api";
import { useEnvironment } from "@/stores/environment";

/** A cursor-paginated list: first page on load (or when the path changes), then "Load more". */
export function useList<T, M = Record<string, unknown>>(path: string | null) {
  const environment = useEnvironment((s) => s.environment);
  const [rows, setRows] = useState<T[]>([]);
  const [meta, setMeta] = useState<M | undefined>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true); setError(null);
    try {
      const res = await api<T[], M & { next_cursor?: string | null }>(path, { environment });
      setRows(res.data); setMeta(res.meta); setCursor(res.meta?.next_cursor ?? null);
    } catch (e) { setError(e as ApiError); }
    finally { setLoading(false); }
  }, [path, environment]);

  useEffect(() => { void load(); }, [load]);

  const loadMore = useCallback(async () => {
    if (!path || !cursor) return;
    setMore(true);
    try {
      const sep = path.includes("?") ? "&" : "?";
      const res = await api<T[], M & { next_cursor?: string | null }>(`${path}${sep}cursor=${encodeURIComponent(cursor)}`, { environment });
      setRows((r) => [...r, ...res.data]); setCursor(res.meta?.next_cursor ?? null);
    } catch (e) { setError(e as ApiError); }
    finally { setMore(false); }
  }, [path, cursor, environment]);

  return { rows, setRows, meta, loading, error, reload: load, loadMore, hasMore: Boolean(cursor), loadingMore: more };
}
