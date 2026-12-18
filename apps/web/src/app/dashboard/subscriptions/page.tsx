"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { Badge, Panel, Segmented, Status } from "@/components/ui/primitives";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { cn } from "@/lib/cn";
import { date, inr, inrShort, int, pct } from "@/lib/format";

interface Plan { id: string; name: string; amount: number; cycle: "MONTHLY" | "YEARLY"; subscribers: number }
interface Sub { id: string; status: string; startedAt: string; nextBillingAt: string | null; cancelledAt: string | null; failedRenewals: number; plan: Omit<Plan, "subscribers">; customer: { id: string; name: string } }
interface Meta { mrr: number; arr: number; active: number; past_due: number; churn_rate_30d: number; churned_30d: number; renewals_30d: number; failed_renewals_30d: number; plans: Plan[] }

const PLAN_ORDER = ["Starter", "Growth", "Scale", "Enterprise"];

export default function SubscriptionsPage() {
  const { data, meta, error, loading, reload } = useApi<Sub[], Meta>("/subscriptions");
  const [status, setStatus] = useState("ACTIVE");
  const [plan, setPlan] = useState<string | null>(null);
  const rows = useMemo(() => (data ?? []).filter((s) => (!status || s.status === status) && (!plan || s.plan.name === plan)), [data, status, plan]);
  const plans = (meta?.plans ?? []).slice().sort((a, b) => PLAN_ORDER.indexOf(a.name) - PLAN_ORDER.indexOf(b.name));
  const liveMrr = (p: Plan) => p.subscribers * (p.cycle === "YEARLY" ? p.amount / 12 : p.amount);

  return (
    <>
      <PageHeader title="Subscriptions" description="Sellers on Kesar Bazaar's plans: what recurs, what renews, and who's leaving." />
      {error ? <Panel><ErrorState error={error} retry={reload} /></Panel> : (
        <>
          <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-3 xl:grid-cols-6">
            {[
              ["MRR", meta && inrShort(meta.mrr)], ["ARR", meta && inrShort(meta.arr)], ["Active", meta && int(meta.active)],
              ["Churn, 30 days", meta && `${pct(meta.churn_rate_30d)} · ${meta.churned_30d}`], ["Renewals, 30 days", meta && int(meta.renewals_30d)],
              ["Failed renewals", meta && int(meta.failed_renewals_30d)],
            ].map(([k, v]) => (
              <div key={k as string} className="flex flex-col-reverse bg-surface px-4 py-3"><dt className="text-xs text-muted">{k}</dt><dd className={cn("text-lg font-semibold tnum", k === "Failed renewals" && meta && meta.failed_renewals_30d > 0 && "text-warn")}>{v ?? <span className="skeleton block h-5 w-16" />}</dd></div>
            ))}
          </dl>

          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {plans.map((p) => (
              <button key={p.id} onClick={() => setPlan(plan === p.name ? null : p.name)} aria-pressed={plan === p.name}
                className={cn("rounded-md border bg-surface p-4 text-left transition-colors", plan === p.name ? "border-accent/60" : "border-line hover:border-line-strong")}>
                <div className="flex items-center justify-between"><span className="text-[14px] font-medium">{p.name}</span><Badge>{p.cycle === "YEARLY" ? "Yearly" : "Monthly"}</Badge></div>
                <div className="mt-2 text-xl font-semibold tnum">{inr(p.amount)}<span className="text-xs font-normal text-faint">/{p.cycle === "YEARLY" ? "yr" : "mo"}</span></div>
                <div className="mt-2 flex justify-between text-xs text-muted"><span>{int(p.subscribers)} active</span><span className="tnum">{inrShort(liveMrr(p))} MRR</span></div>
                {meta && meta.mrr > 0 && <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/5"><div className="h-full bg-accent" style={{ width: `${(liveMrr(p) / meta.mrr) * 100}%` }} /></div>}
              </button>
            ))}
            {!meta && Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-32" />)}
          </div>

          <section className="rounded-md border border-line bg-surface">
            <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
              <Segmented label="Subscription state" value={status} onChange={setStatus} options={[{ value: "ACTIVE", label: "Active" }, { value: "PAST_DUE", label: "Past due" }, { value: "CANCELLED", label: "Cancelled" }, { value: "", label: "All" }]} />
              {plan && <button onClick={() => setPlan(null)} className="text-xs text-muted hover:text-fg">{plan} plan only · clear</button>}
              <span className="ml-auto text-xs text-faint">{rows.length} shown</span>
            </div>
            {loading && !data ? <TableSkeleton rows={8} cols={5} /> : rows.length === 0 ? <EmptyState title="No subscriptions here" body="Try another state or plan." /> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-[13px]">
                  <thead className="text-left text-xs text-faint"><tr className="border-b border-line"><th className="px-4 py-2.5 font-normal">Subscriber</th><th className="px-4 py-2.5 font-normal">Plan</th><th className="px-4 py-2.5 font-normal">Status</th><th className="px-4 py-2.5 text-right font-normal">Started</th><th className="px-4 py-2.5 text-right font-normal">Next charge</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {rows.slice(0, 200).map((s) => (
                      <tr key={s.id} className="hover:bg-white/3">
                        <td className="px-4 py-2.5"><Link href={`/dashboard/subscriptions/${s.id}`} className="hover:text-accent">{s.customer.name}</Link></td>
                        <td className="px-4 py-2.5 text-muted">{s.plan.name} · {inr(s.plan.amount)}/{s.plan.cycle === "YEARLY" ? "yr" : "mo"}</td>
                        <td className="px-4 py-2.5"><Status value={s.status} />{s.failedRenewals > 0 && <span className="ml-2 text-[11px] text-warn">{s.failedRenewals} failed</span>}</td>
                        <td className="px-4 py-2.5 text-right text-muted tnum">{date(s.startedAt)}</td>
                        <td className="px-4 py-2.5 text-right text-muted tnum">{s.status === "CANCELLED" ? `Ended ${date(s.cancelledAt!)}` : s.nextBillingAt ? date(s.nextBillingAt) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
