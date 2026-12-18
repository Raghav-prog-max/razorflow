"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/app/icons";
import { useCan } from "@/components/app/session";
import { PageHeader } from "@/components/app/shell";
import { Button, Segmented, Status } from "@/components/ui/primitives";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { useList } from "@/hooks/use-list";
import { date, inr, inrShort, int } from "@/lib/format";

interface Invoice { id: string; number: string; status: string; issuedAt: string; dueAt: string; total: number; amountPaid: number; customer: { id: string; name: string } }
type Summary = Record<string, { count: number; total: number; paid: number }>;

const STATES = ["", "DRAFT", "SENT", "VIEWED", "PARTIALLY_PAID", "PAID", "OVERDUE"];
const label = (s: string) => (s === "" ? "All" : s === "PARTIALLY_PAID" ? "Part paid" : s.charAt(0) + s.slice(1).toLowerCase());

export default function InvoicesPage() {
  const router = useRouter();
  const canWrite = useCan("invoices:write");
  const [status, setStatus] = useState("");
  const { rows, meta, loading, error, reload, loadMore, hasMore, loadingMore } = useList<Invoice, { total: number; summary: Summary }>(`/invoices?limit=30${status ? `&status=${status}` : ""}`);
  const s = meta?.summary ?? {};
  const outstanding = Object.entries(s).filter(([k]) => k !== "PAID" && k !== "DRAFT").reduce((a, [, v]) => a + v.total - v.paid, 0);

  return (
    <>
      <PageHeader title="Invoices" description="GST invoices for your business customers, from draft to paid."
        actions={canWrite && <Button variant="primary" icon={<Icon name="plus" size={14} />} onClick={() => router.push("/dashboard/invoices/new")}>New invoice</Button>} />
      <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-4">
        {[
          ["Outstanding", meta ? inrShort(outstanding) : ""],
          ["Overdue", meta ? `${int(s.OVERDUE?.count ?? 0)} · ${inrShort((s.OVERDUE?.total ?? 0) - (s.OVERDUE?.paid ?? 0))}` : ""],
          ["Collected", meta ? inrShort(Object.values(s).reduce((a, v) => a + v.paid, 0)) : ""],
          ["Drafts", meta ? int(s.DRAFT?.count ?? 0) : ""],
        ].map(([k, v]) => (
          <div key={k} className="flex flex-col-reverse bg-surface px-4 py-3"><dt className="text-xs text-muted">{k}</dt><dd className={k === "Overdue" && (s.OVERDUE?.count ?? 0) > 0 ? "text-lg font-semibold text-bad tnum" : "text-lg font-semibold tnum"}>{v || <span className="skeleton block h-5 w-20" />}</dd></div>
        ))}
      </dl>
      <section className="rounded-md border border-line bg-surface">
        <div className="no-scrollbar overflow-x-auto border-b border-line p-3">
          <Segmented label="Invoice state" value={status} onChange={setStatus} options={STATES.map((v) => ({ value: v, label: `${label(v)}${v && s[v] ? ` ${s[v]!.count}` : ""}` }))} />
        </div>
        {error ? <ErrorState error={error} retry={reload} /> : loading ? <TableSkeleton rows={8} cols={5} /> : rows.length === 0 ? (
          <EmptyState title="No invoices in this state" body="Invoices you create and send show up here with their payment status." action={canWrite ? <Link href="/dashboard/invoices/new" className="text-[13px] text-accent">Create an invoice</Link> : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-[13px]">
              <thead className="text-left text-xs text-faint"><tr className="border-b border-line"><th className="px-4 py-2.5 font-normal">Invoice</th><th className="px-4 py-2.5 font-normal">Customer</th><th className="px-4 py-2.5 font-normal">Status</th><th className="px-4 py-2.5 text-right font-normal">Total</th><th className="px-4 py-2.5 text-right font-normal">Balance</th><th className="px-4 py-2.5 text-right font-normal">Due</th></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((i) => (
                  <tr key={i.id} onClick={() => router.push(`/dashboard/invoices/${i.id}`)} className="cursor-pointer hover:bg-white/3">
                    <td className="px-4 py-2.5"><Link href={`/dashboard/invoices/${i.id}`} onClick={(e) => e.stopPropagation()} className="font-mono text-[12px] hover:text-accent">{i.number}</Link></td>
                    <td className="max-w-56 truncate px-4 py-2.5 text-muted">{i.customer.name}</td>
                    <td className="px-4 py-2.5"><Status value={i.status} /></td>
                    <td className="px-4 py-2.5 text-right tnum">{inr(i.total)}</td>
                    <td className="px-4 py-2.5 text-right tnum text-muted">{inr(Math.max(0, i.total - i.amountPaid))}</td>
                    <td className={i.status === "OVERDUE" ? "px-4 py-2.5 text-right text-bad tnum" : "px-4 py-2.5 text-right text-muted tnum"}>{date(i.dueAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hasMore && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={loadMore} loading={loadingMore}>Load more</Button></div>}
      </section>
    </>
  );
}
