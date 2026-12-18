"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/app/icons";
import { PageHeader } from "@/components/app/shell";
import { Button, Input } from "@/components/ui/primitives";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { useDebounced } from "@/hooks/misc";
import { useList } from "@/hooks/use-list";
import { date, inr, int } from "@/lib/format";

interface Customer { id: string; name: string; email: string; phone: string | null; city: string | null; state: string | null; createdAt: string; total_spend: number; payments: number }

export default function CustomersPage() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const query = useDebounced(q.trim(), 300);
  const { rows, meta, loading, error, reload, loadMore, hasMore, loadingMore } = useList<Customer, { total: number }>(`/customers?limit=30${query ? `&q=${encodeURIComponent(query)}` : ""}`);
  return (
    <>
      <PageHeader title="Customers" description={meta ? `${int(meta.total)} ${query ? "matching" : "people and businesses who have paid you"}.` : "Everyone who has paid you."} />
      <section className="rounded-md border border-line bg-surface">
        <div className="border-b border-line p-3"><div className="max-w-sm"><Input aria-label="Search customers" leading={<Icon name="search" size={14} />} placeholder="Name, email or customer id" value={q} onChange={(e) => setQ(e.target.value)} className="h-8" /></div></div>
        {error ? <ErrorState error={error} retry={reload} /> : loading ? <TableSkeleton rows={10} cols={5} /> : rows.length === 0 ? <EmptyState title="No customers match" body={`Nobody matches “${query}”. Try part of a name or an email.`} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead className="text-left text-xs text-faint"><tr className="border-b border-line"><th className="px-4 py-2.5 font-normal">Customer</th><th className="px-4 py-2.5 font-normal">Location</th><th className="px-4 py-2.5 text-right font-normal">Payments</th><th className="px-4 py-2.5 text-right font-normal">Total spend</th><th className="px-4 py-2.5 text-right font-normal">Customer since</th></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((c) => (
                  <tr key={c.id} onClick={() => router.push(`/dashboard/customers/${c.id}`)} className="cursor-pointer hover:bg-white/3">
                    <td className="px-4 py-2.5"><Link href={`/dashboard/customers/${c.id}`} onClick={(e) => e.stopPropagation()} className="hover:text-accent">{c.name}</Link><div className="text-xs text-faint">{c.email}</div></td>
                    <td className="px-4 py-2.5 text-muted">{c.city ?? "—"}{c.state ? `, ${c.state}` : ""}</td>
                    <td className="px-4 py-2.5 text-right tnum">{int(c.payments)}</td>
                    <td className="px-4 py-2.5 text-right tnum">{inr(c.total_spend)}</td>
                    <td className="px-4 py-2.5 text-right text-muted tnum">{date(c.createdAt)}</td>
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
