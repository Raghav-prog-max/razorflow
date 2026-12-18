"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { PaymentsTable } from "@/components/app/payments-table";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, Mono, Segmented } from "@/components/ui/primitives";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { dateTime, inr } from "@/lib/format";
import { useEnvironment } from "@/stores/environment";

interface Entry { id: string; type: string; paymentId: string | null; amount: number; balance: number; description: string; createdAt: string }

const TYPES = [
  { value: "", label: "All" }, { value: "PAYMENT", label: "Payments" }, { value: "FEE", label: "Fees" },
  { value: "REFUND", label: "Refunds" }, { value: "SETTLEMENT", label: "Settlements" }, { value: "PAYOUT", label: "Payouts" },
];
const TYPE_TONE: Record<string, "ok" | "warn" | "info" | "accent" | "neutral"> = { PAYMENT: "ok", FEE: "neutral", REFUND: "warn", SETTLEMENT: "info", PAYOUT: "accent" };

function Ledger({ type, setType }: { type: string; setType: (t: string) => void }) {
  const environment = useEnvironment((s) => s.environment);
  const { data, meta, error, loading, reload } = useApi<Entry[], { next_cursor: string | null; balance: number }>(`/ledger?limit=40${type ? `&type=${type}` : ""}`);
  const [extra, setExtra] = useState<{ rows: Entry[]; cursor: string | null; key: string }>({ rows: [], cursor: null, key: "" });
  const key = `${environment}:${type}`;
  const rows = extra.key === key ? [...(data ?? []), ...extra.rows] : data ?? [];
  const cursor = extra.key === key && extra.rows.length ? extra.cursor : meta?.next_cursor ?? null;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);

  async function more() {
    if (!cursor) return;
    setBusy(true);
    try {
      const res = await api<Entry[], { next_cursor: string | null }>(`/ledger?limit=40&cursor=${encodeURIComponent(cursor)}${type ? `&type=${type}` : ""}`);
      setExtra((x) => ({ rows: [...(x.key === key ? x.rows : []), ...res.data], cursor: res.meta?.next_cursor ?? null, key }));
    } catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  }

  return (
    <section className="rounded-md border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-3">
        <div className="no-scrollbar -mx-1 overflow-x-auto px-1"><Segmented label="Entry type" value={type} onChange={setType} options={TYPES} /></div>
        {meta && <div className="text-xs text-muted">Balance <span className="ml-1 text-[15px] font-semibold text-fg tnum">{inr(meta.balance)}</span></div>}
      </div>
      {error || err ? <ErrorState error={(error ?? err)!} retry={reload} /> : loading && !data ? <TableSkeleton rows={10} cols={5} /> : rows.length === 0 ? (
        <EmptyState title="No ledger entries yet" body="Every payment, fee, refund, settlement and payout adds an entry here." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead className="text-left text-xs text-faint">
              <tr className="border-b border-line"><th className="px-4 py-2.5 font-normal">Entry</th><th className="px-4 py-2.5 font-normal">Type</th><th className="px-4 py-2.5 font-normal">Description</th><th className="px-4 py-2.5 text-right font-normal">Amount</th><th className="px-4 py-2.5 text-right font-normal">Balance</th><th className="px-4 py-2.5 text-right font-normal">When</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2.5"><Mono className="text-muted">{e.id}</Mono></td>
                  <td className="px-4 py-2.5"><Badge tone={TYPE_TONE[e.type] ?? "neutral"}>{e.type.charAt(0) + e.type.slice(1).toLowerCase()}</Badge></td>
                  <td className="max-w-72 truncate px-4 py-2.5 text-muted">{e.paymentId ? <a href={`/dashboard/payments/${e.paymentId}`} className="hover:text-fg">{e.description}</a> : e.description}</td>
                  <td className={cn("px-4 py-2.5 text-right tnum", e.amount < 0 ? "text-muted" : "text-ok")}>{e.amount < 0 ? "−" : "+"}{inr(Math.abs(e.amount), { decimals: true })}</td>
                  <td className="px-4 py-2.5 text-right tnum">{inr(e.balance, { decimals: true })}</td>
                  <td className="px-4 py-2.5 text-right text-xs text-muted tnum whitespace-nowrap">{dateTime(e.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {cursor && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={more} loading={busy}>Load more</Button></div>}
        </div>
      )}
    </section>
  );
}

function TransactionsView() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const tab = params.get("type") !== null ? "ledger" : (params.get("tab") ?? "payments");
  const type = params.get("type") ?? "";
  const go = (next: Record<string, string>) => router.replace(`${path}?${new URLSearchParams(next).toString()}`, { scroll: false });
  return (
    <>
      <PageHeader
        title="Transactions"
        description="Every payment as it happens, and every rupee in the ledger that explains your balance."
        actions={<Segmented label="View" value={tab} onChange={(v) => go(v === "ledger" ? { type: "" } : {})} options={[{ value: "payments", label: "Live payments" }, { value: "ledger", label: "Ledger" }]} />}
      />
      {tab === "ledger" ? <Ledger type={type} setType={(t) => go({ type: t })} /> : <PaymentsTable live />}
    </>
  );
}

export default function TransactionsPage() {
  return <Suspense fallback={<TableSkeleton />}><TransactionsView /></Suspense>;
}
