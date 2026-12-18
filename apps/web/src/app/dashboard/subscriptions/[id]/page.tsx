"use client";

import Link from "next/link";
import { use, useState } from "react";
import { useCan } from "@/components/app/session";
import { Dialog } from "@/components/ui/dialog";
import { Button, Mono, Panel, Status } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { invalidate, useApi } from "@/hooks/use-api";
import { api, type ApiError } from "@/lib/api";
import { date, dateTime, inr, METHOD } from "@/lib/format";
import { toast } from "@/stores/ui";

interface Sub {
  id: string; status: string; startedAt: string; nextBillingAt: string | null; cancelledAt: string | null; failedRenewals: number;
  plan: { name: string; amount: number; cycle: "MONTHLY" | "YEARLY" };
  customer: { id: string; name: string; email: string; city: string | null };
  payments: { id: string; amount: number; status: string; createdAt: string; failureReason: string | null; methodType: string }[];
}

export default function SubscriptionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, loading, reload } = useApi<Sub>(`/subscriptions/${id}`);
  const canWrite = useCan("subscriptions:write");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (error) return <Panel><ErrorState error={error} retry={reload} /></Panel>;
  if (loading || !data) return <div className="skeleton h-96" />;
  const s = data;
  const paid = s.payments.filter((p) => p.status === "CAPTURED");
  const collected = paid.reduce((a, p) => a + p.amount, 0);

  async function cancel() {
    setBusy(true);
    try {
      await api(`/subscriptions/${s.id}/cancel`, { method: "POST", body: {} });
      toast({ tone: "ok", title: "Subscription cancelled", detail: `${s.customer.name} won't be charged again.` });
      invalidate("/subscriptions"); setConfirm(false); await reload();
    } catch (e) { toast({ tone: "bad", title: "Couldn't cancel", detail: (e as ApiError).message }); }
    finally { setBusy(false); }
  }

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-xs text-faint"><Link href="/dashboard/subscriptions" className="hover:text-fg">Subscriptions</Link> / <span className="text-muted">{s.id}</span></nav>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-3"><h1 className="text-[22px] font-semibold tracking-tight">{s.customer.name}</h1><Status value={s.status} /></div>
          <p className="mt-1 text-[13px] text-muted">{s.plan.name} plan · {inr(s.plan.amount)} {s.plan.cycle === "YEARLY" ? "a year" : "a month"} · since {date(s.startedAt)}</p>
        </div>
        {s.status !== "CANCELLED" && canWrite && <Button variant="danger" onClick={() => setConfirm(true)}>Cancel subscription</Button>}
      </header>
      <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-4">
        {[["Collected to date", inr(collected)], ["Renewals paid", String(paid.length)], ["Failed renewals", String(s.failedRenewals)], [s.status === "CANCELLED" ? "Ended" : "Next charge", s.status === "CANCELLED" ? date(s.cancelledAt!) : s.nextBillingAt ? date(s.nextBillingAt) : "—"]].map(([k, v]) => (
          <div key={k} className="flex flex-col-reverse bg-surface px-4 py-3"><dt className="text-xs text-muted">{k}</dt><dd className="text-lg font-semibold tnum">{v}</dd></div>
        ))}
      </dl>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Panel title="Billing history" bodyClassName="p-0">
          {s.payments.length === 0 ? <p className="p-4 text-[13px] text-muted">No charges yet.</p> : (
            <ul className="divide-y divide-line">
              {s.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                  <div className="min-w-0"><Link href={`/dashboard/payments/${p.id}`} className="hover:text-accent"><Mono>{p.id}</Mono></Link><div className="truncate text-xs text-faint">{dateTime(p.createdAt)} · {METHOD[p.methodType]}{p.failureReason ? ` · ${p.failureReason}` : ""}</div></div>
                  <div className="flex items-center gap-3"><span className="tnum">{inr(p.amount)}</span><Status value={p.status} /></div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Subscriber">
          <Link href={`/dashboard/customers/${s.customer.id}`} className="text-[13px] text-accent hover:underline">{s.customer.name}</Link>
          <div className="text-xs text-faint">{s.customer.email}{s.customer.city ? ` · ${s.customer.city}` : ""}</div>
        </Panel>
      </div>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Cancel this subscription?"
        description={`${s.customer.name} keeps access until the end of the current period and won't be charged again. This can't be undone; they would need to subscribe again.`}
        footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>Keep it</Button><Button variant="danger" loading={busy} onClick={cancel}>Cancel subscription</Button></>}>
        <p className="text-[13px] text-muted">The cancellation is recorded in the audit log with your name.</p>
      </Dialog>
    </>
  );
}
