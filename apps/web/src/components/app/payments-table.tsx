"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Input, Mono, Status } from "@/components/ui/primitives";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { useDebounced } from "@/hooks/misc";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { dateTime, inr, METHOD } from "@/lib/format";
import type { PaymentRow } from "@/lib/types";
import { useEnvironment } from "@/stores/environment";
import { Icon } from "./icons";

const STATUSES = ["CAPTURED", "AUTHORIZED", "FAILED", "REFUNDED", "CREATED"];
const METHODS = ["UPI", "CARD", "NETBANKING", "WALLET"];
const RISKS = ["LOW", "MEDIUM", "HIGH"];

export interface Filters { status: string; method: string; risk: string; q: string; min: string; max: string; from: string; to: string }
const KEYS: (keyof Filters)[] = ["status", "method", "risk", "q", "min", "max", "from", "to"];

/** Filters live in the URL, so a filtered view can be bookmarked or shared. */
function useUrlFilters(): [Filters, (patch: Partial<Filters>) => void, () => void] {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const filters = useMemo(() => Object.fromEntries(KEYS.map((k) => [k, params.get(k) ?? ""])) as unknown as Filters, [params]);
  const set = useCallback((patch: Partial<Filters>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    router.replace(`${path}?${next.toString()}`, { scroll: false });
  }, [params, router, path]);
  const clear = useCallback(() => router.replace(path, { scroll: false }), [router, path]);
  return [filters, set, clear];
}

function toQuery(f: Filters, cursor?: string | null) {
  const q = new URLSearchParams({ limit: "30" });
  if (f.status) q.set("status", f.status);
  if (f.method) q.set("method", f.method);
  if (f.risk) q.set("risk", f.risk);
  if (f.q) q.set("q", f.q);
  // The form takes rupees; the API takes paise.
  if (f.min) q.set("min", String(Math.round(Number(f.min) * 100)));
  if (f.max) q.set("max", String(Math.round(Number(f.max) * 100)));
  if (f.from) q.set("from", new Date(f.from + "T00:00:00+05:30").toISOString());
  if (f.to) q.set("to", new Date(f.to + "T23:59:59+05:30").toISOString());
  if (cursor) q.set("cursor", cursor);
  return q.toString();
}

function Chips({ label, options, value, onChange, render }: { label: string; options: string[]; value: string; onChange: (v: string) => void; render?: (o: string) => string }) {
  const selected = value ? value.split(",") : [];
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      {options.map((o) => {
        const on = selected.includes(o);
        return (
          <button
            key={o} aria-pressed={on}
            onClick={() => onChange((on ? selected.filter((x) => x !== o) : [...selected, o]).join(","))}
            className={cn("h-7 rounded-[5px] border px-2 text-xs transition-colors", on ? "border-accent/50 bg-accent-soft text-fg" : "border-line text-muted hover:border-line-strong hover:text-fg")}
          >
            {render ? render(o) : o.charAt(0) + o.slice(1).toLowerCase()}
          </button>
        );
      })}
    </div>
  );
}

export function RiskPill({ score }: { score: number | undefined }) {
  if (score === undefined) return <span className="text-faint">—</span>;
  const tone = score >= 85 ? "bad" : score >= 60 ? "bad" : score >= 30 ? "warn" : "neutral";
  return <Badge tone={tone} className="tnum">{score}</Badge>;
}

/**
 * The payments list used by Transactions and Payments. With `live`, new payments
 * matching no filter are polled and prepended while you watch the first page.
 */
export function PaymentsTable({ live = false }: { live?: boolean }) {
  const [f, set, clear] = useUrlFilters();
  const environment = useEnvironment((s) => s.environment);
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const rowsRef = useRef(rows);
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  const router = useRouter();
  const [cursor, setCursor] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [qInput, setQInput] = useState(f.q);
  const q = useDebounced(qInput, 300);
  const query = toQuery(f);
  const active = KEYS.filter((k) => f[k]).length;

  useEffect(() => { if (q !== f.q) set({ q }); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  // Loading is "the rows on screen are not for this query yet": no state set inside the effect.
  const key = `${environment}?${query}`;
  const loading = loadedKey !== key;
  const fetchPage = useCallback(() => api<PaymentRow[], { next_cursor: string | null; total: number }>(`/payments?${query}`, { environment }), [query, environment]);
  const apply = useCallback((k: string) => ({
    ok: (res: Awaited<ReturnType<typeof fetchPage>>) => { setRows(res.data); setCursor(res.meta?.next_cursor ?? null); setTotal(res.meta?.total ?? null); setError(null); setLoadedKey(k); },
    fail: (e: unknown) => { setError(e as ApiError); setLoadedKey(k); },
  }), []);
  useEffect(() => {
    let live = true;
    const { ok, fail } = apply(key);
    fetchPage().then((r) => live && ok(r), (e) => live && fail(e));
    return () => { live = false; };
  }, [fetchPage, apply, key]);
  const load = () => { setLoadedKey(null); const { ok, fail } = apply(key); fetchPage().then(ok, fail); };

  // Live: poll the newest payments and prepend the ones we haven't seen (only unfiltered views).
  useEffect(() => {
    if (!live || active > 0) return;
    const t = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const newest = rowsRef.current[0]?.createdAt;
      if (!newest) return;
      try {
        const res = await api<PaymentRow[]>(`/analytics/feed?since=${encodeURIComponent(newest)}&limit=20`, { environment });
        if (!res.data.length) return;
        setFresh(new Set(res.data.map((p) => p.id)));
        setTotal((n) => (n === null ? n : n + res.data.length));
        setRows((r) => [...res.data.filter((p) => !r.some((x) => x.id === p.id)), ...r]);
      } catch { /* the status light in the top bar reports outages */ }
    }, 5000);
    return () => clearInterval(t);
  }, [live, active, environment]);

  async function loadMore() {
    if (!cursor) return;
    setMore(true);
    try {
      const res = await api<PaymentRow[], { next_cursor: string | null }>(`/payments?${toQuery(f, cursor)}`, { environment });
      setRows((r) => [...r, ...res.data]); setCursor(res.meta?.next_cursor ?? null);
    } catch (e) { setError(e as ApiError); }
    finally { setMore(false); }
  }

  return (
    <section className="rounded-md border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <div className="min-w-[200px] flex-1 sm:max-w-xs">
          <Input aria-label="Search payments" leading={<Icon name="search" size={14} />} placeholder="Payment id, order id, customer…" value={qInput} onChange={(e) => setQInput(e.target.value)} className="h-8" />
        </div>
        <Button size="sm" variant={open || active ? "secondary" : "ghost"} icon={<Icon name="filter" size={14} />} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="pay-filters">
          Filters{active ? ` · ${active}` : ""}
        </Button>
        {active > 0 && <Button size="sm" variant="ghost" onClick={() => { setQInput(""); clear(); }}>Clear</Button>}
        <span className="ml-auto text-xs text-faint tnum" role="status">
          {total !== null ? `${total.toLocaleString("en-IN")} payments` : ""}
          {live && !active && <span className="ml-2 inline-flex items-center gap-1.5 text-ok"><span className="size-1.5 animate-pulse rounded-full bg-ok" />Live</span>}
        </span>
      </div>
      {open && (
        <div id="pay-filters" className="grid gap-3 border-b border-line bg-bg/40 p-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="grid gap-1.5"><span className="text-[11px] text-faint">Status</span><Chips label="Status" options={STATUSES} value={f.status} onChange={(v) => set({ status: v })} /></div>
          <div className="grid gap-1.5"><span className="text-[11px] text-faint">Method</span><Chips label="Method" options={METHODS} value={f.method} onChange={(v) => set({ method: v })} render={(o) => METHOD[o]!} /></div>
          <div className="grid gap-1.5"><span className="text-[11px] text-faint">Risk level</span><Chips label="Risk level" options={RISKS} value={f.risk} onChange={(v) => set({ risk: v })} /></div>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1.5 text-[11px] text-faint">Min ₹<Input type="number" min={0} inputMode="decimal" value={f.min} onChange={(e) => set({ min: e.target.value })} className="h-8" /></label>
            <label className="grid gap-1.5 text-[11px] text-faint">Max ₹<Input type="number" min={0} inputMode="decimal" value={f.max} onChange={(e) => set({ max: e.target.value })} className="h-8" /></label>
            <label className="grid gap-1.5 text-[11px] text-faint">From<Input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} className="h-8" /></label>
            <label className="grid gap-1.5 text-[11px] text-faint">To<Input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} className="h-8" /></label>
          </div>
        </div>
      )}

      {error ? <ErrorState error={error} retry={load} /> : loading ? <TableSkeleton rows={10} cols={6} /> : rows.length === 0 ? (
        <EmptyState title="No payments match" body={active ? "Loosen a filter or clear them all to see every payment." : "Payments appear here as soon as your integration creates one."} action={active ? <Button size="sm" onClick={() => { setQInput(""); clear(); }}>Clear filters</Button> : undefined} />
      ) : (
        <>
          {/* desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[13px]">
              <thead className="text-left text-xs text-faint">
                <tr className="border-b border-line">
                  <th className="px-4 py-2.5 font-normal">Payment</th><th className="px-4 py-2.5 font-normal">Customer</th><th className="px-4 py-2.5 font-normal">Method</th>
                  <th className="px-4 py-2.5 text-right font-normal">Amount</th><th className="px-4 py-2.5 font-normal">Status</th><th className="px-4 py-2.5 text-right font-normal">Risk</th><th className="px-4 py-2.5 text-right font-normal">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((p) => (
                  <tr key={p.id} onClick={() => router.push(`/dashboard/payments/${p.id}`)} className={cn("group cursor-pointer transition-colors hover:bg-white/3", fresh.has(p.id) && "animate-[pulse_1.2s_ease-out_1] bg-accent/5")}>
                    <td className="px-4 py-2.5"><Link href={`/dashboard/payments/${p.id}`} onClick={(e) => e.stopPropagation()}><Mono className="text-fg group-hover:text-accent">{p.id}</Mono></Link><div className="max-w-56 truncate text-xs text-faint">{p.description}</div></td>
                    <td className="max-w-48 truncate px-4 py-2.5 text-muted">{p.customer?.name ?? "Guest"}</td>
                    <td className="px-4 py-2.5 text-muted">{METHOD[p.methodType]}{p.bank ? <span className="text-faint"> · {p.bank}</span> : null}</td>
                    <td className="px-4 py-2.5 text-right tnum">{inr(p.amount)}</td>
                    <td className="px-4 py-2.5"><Status value={p.status} />{p.failureReason && <div className="mt-0.5 max-w-44 truncate text-[11px] text-faint" title={p.failureReason}>{p.failureReason}</div>}</td>
                    <td className="px-4 py-2.5 text-right"><RiskPill score={p.risk?.score} /></td>
                    <td className="px-4 py-2.5 text-right text-xs text-muted tnum whitespace-nowrap">{dateTime(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* mobile cards */}
          <ul className="divide-y divide-line md:hidden">
            {rows.map((p) => (
              <li key={p.id}>
                <Link href={`/dashboard/payments/${p.id}`} className="flex items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-[14px]">{p.customer?.name ?? "Guest"}</div>
                    <div className="mt-0.5 truncate text-xs text-faint">{METHOD[p.methodType]} · {dateTime(p.createdAt)}</div>
                  </div>
                  <div className="text-right"><div className="text-[14px] tnum">{inr(p.amount)}</div><div className="mt-1"><Status value={p.status} /></div></div>
                </Link>
              </li>
            ))}
          </ul>
          {cursor && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={loadMore} loading={more}>Load more</Button></div>}
        </>
      )}
    </section>
  );
}
