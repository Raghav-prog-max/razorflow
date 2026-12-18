"use client";

import Link from "next/link";
import { use, useMemo, useState } from "react";
import { RiskPill } from "@/components/app/payments-table";
import { TimeChart } from "@/components/charts/time-chart";
import { Badge, Mono, Panel, Segmented, Status } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { cn } from "@/lib/cn";
import { ago, date, dateTime, inr, inrShort, METHOD } from "@/lib/format";

interface Data {
  customer: { id: string; name: string; email: string; phone: string | null; city: string | null; state: string | null; createdAt: string; methods: { id: string; type: string; label: string; last4: string | null; network: string | null; bank: string | null }[] };
  metrics: { total_spend: number; net_spend: number; payments: number; successful: number; average_order_value: number; lifetime_value: number; risk_score: number; first_payment_at: string | null; last_payment_at: string | null };
  segment: string | null;
  payments: { id: string; amount: number; status: string; methodType: string; description: string | null; createdAt: string; failureReason: string | null; risk: { score: number } | null }[];
  invoices: { id: string; number: string; status: string; total: number; issuedAt: string }[];
  subscriptions: { id: string; status: string; startedAt: string; plan: { name: string; amount: number; cycle: string } }[];
  refunds: { id: string; paymentId: string; amount: number; reason: string; status: string; createdAt: string }[];
  links: { id: string; description: string; amount: number; status: string; createdAt: string }[];
}

const SEGMENT_NOTE: Record<string, string> = {
  Champions: "Buys often, recently, and spends the most. Worth looking after.",
  Loyal: "Steady repeat buyer.",
  Promising: "Recent and fairly frequent, with room to grow.",
  "Needs attention": "Spending less, or less often, than they used to.",
  Dormant: "No purchases in a long time.",
};

type Tab = "overview" | "payments" | "invoices" | "subscriptions" | "refunds" | "activity";

export default function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, loading, reload } = useApi<Data>(`/customers/${id}`);
  const [tab, setTab] = useState<Tab>("overview");

  const monthly = useMemo(() => {
    if (!data) return null;
    const m = new Map<string, number>();
    const now = new Date();
    for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); m.set(`${d.getFullYear()}-${d.getMonth()}`, 0); }
    for (const p of data.payments) {
      if (p.status !== "CAPTURED" && p.status !== "REFUNDED") continue;
      const d = new Date(p.createdAt); const k = `${d.getFullYear()}-${d.getMonth()}`;
      if (m.has(k)) m.set(k, m.get(k)! + p.amount);
    }
    return { x: [...m.keys()].map((k) => { const [y, mo] = k.split("-").map(Number); return new Date(y!, mo!, 1).toLocaleDateString("en-IN", { month: "short" }); }), v: [...m.values()] };
  }, [data]);

  const activity = useMemo(() => {
    if (!data) return [];
    const ev: { at: string; text: string; tone: "ok" | "bad" | "warn" | "info" | "neutral"; href?: string }[] = [
      { at: data.customer.createdAt, text: "Became a customer", tone: "info" },
      ...data.payments.map((p) => ({ at: p.createdAt, text: `${p.status === "FAILED" ? "Payment failed" : "Paid"} ${inr(p.amount)} by ${METHOD[p.methodType]}${p.failureReason ? ` · ${p.failureReason}` : ""}`, tone: (p.status === "FAILED" ? "bad" : "ok") as "ok" | "bad", href: `/dashboard/payments/${p.id}` })),
      ...data.refunds.map((r) => ({ at: r.createdAt, text: `Refunded ${inr(r.amount)} · ${r.reason}`, tone: "warn" as const, href: `/dashboard/payments/${r.paymentId}` })),
      ...data.invoices.map((i) => ({ at: i.issuedAt, text: `Invoiced ${inr(i.total)} (${i.number})`, tone: "neutral" as const, href: `/dashboard/invoices/${i.id}` })),
      ...data.subscriptions.map((s) => ({ at: s.startedAt, text: `Subscribed to ${s.plan.name}`, tone: "info" as const, href: `/dashboard/subscriptions/${s.id}` })),
      ...data.links.map((l) => ({ at: l.createdAt, text: `Sent a payment link for ${inr(l.amount)}`, tone: "neutral" as const })),
    ];
    return ev.sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 60);
  }, [data]);

  if (error) return <Panel><ErrorState error={error} retry={reload} /></Panel>;
  if (loading || !data) return <div className="grid gap-4"><div className="skeleton h-28" /><div className="skeleton h-80" /></div>;
  const { customer: c, metrics: m } = data;
  const initials = c.name.split(" ").map((x) => x[0]).slice(0, 2).join("");
  const successRate = m.payments ? m.successful / m.payments : 0;

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-xs text-faint"><Link href="/dashboard/customers" className="hover:text-fg">Customers</Link> / <span className="text-muted">{c.name}</span></nav>
      <header className="mb-5 flex flex-wrap items-center gap-4">
        <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-[15px] font-semibold text-accent">{initials}</span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-[22px] font-semibold tracking-tight">{c.name}</h1>{data.segment && <Badge tone="accent" className="cursor-help" >{data.segment}</Badge>}</div>
          <p className="text-[13px] text-muted">{c.email} · {c.phone ?? "no phone"} · {c.city ?? "—"}{c.state ? `, ${c.state}` : ""} · <Mono>{c.id}</Mono></p>
          {data.segment && SEGMENT_NOTE[data.segment] && <p className="mt-0.5 text-xs text-faint">Segment from the k-means RFM model: {SEGMENT_NOTE[data.segment]}</p>}
        </div>
      </header>

      <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-3 xl:grid-cols-6">
        {[
          ["Total spend", inr(m.total_spend)], ["Net of refunds", inr(m.net_spend)], ["Average order", inr(m.average_order_value)],
          ["Payments", `${m.payments} · ${(successRate * 100).toFixed(0)}% ok`], ["3-year value at this pace", inrShort(m.lifetime_value)], ["Highest risk score", String(m.risk_score)],
        ].map(([k, v]) => <div key={k} className="flex flex-col-reverse bg-surface px-4 py-3"><dt className="text-xs text-muted">{k}</dt><dd className={cn("text-lg font-semibold tnum", k === "Highest risk score" && m.risk_score >= 60 && "text-bad")}>{v}</dd></div>)}
      </dl>

      <div className="no-scrollbar mb-4 overflow-x-auto">
        <Segmented label="Customer sections" value={tab} onChange={setTab} options={[
          { value: "overview", label: "Overview" }, { value: "payments", label: `Payments ${data.payments.length}` }, { value: "invoices", label: `Invoices ${data.invoices.length}` },
          { value: "subscriptions", label: `Subscriptions ${data.subscriptions.length}` }, { value: "refunds", label: `Refunds ${data.refunds.length}` }, { value: "activity", label: "Activity" },
        ]} />
      </div>

      {tab === "overview" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Panel title="Spend by month" description="Captured payments, last 12 months">{monthly && <TimeChart title="Monthly spend" x={monthly.x} kind="bar" fmt="inr" height={200} series={[{ name: "Spend", values: monthly.v }]} />}</Panel>
          <div className="grid content-start gap-4">
            <Panel title="Saved methods">
              {c.methods.length === 0 ? <p className="text-[13px] text-muted">None saved.</p> : (
                <ul className="grid gap-2">{c.methods.map((pm) => <li key={pm.id} className="flex justify-between text-[13px]"><span className="text-muted">{METHOD[pm.type]}</span><Mono>{pm.last4 && !pm.label.includes(pm.last4) ? `${pm.label} •• ${pm.last4}` : pm.label}</Mono></li>)}</ul>
              )}
            </Panel>
            <Panel title="Recent activity" bodyClassName="p-0">
              <ActivityList items={activity.slice(0, 6)} />
            </Panel>
          </div>
        </div>
      )}
      {tab === "payments" && <Panel bodyClassName="p-0">
        <ul className="divide-y divide-line">{data.payments.map((p) => (
          <li key={p.id}><Link href={`/dashboard/payments/${p.id}`} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-4 px-4 py-2.5 text-[13px] hover:bg-white/3">
            <span className="min-w-0"><Mono>{p.id}</Mono><span className="block truncate text-xs text-faint">{p.description} · {dateTime(p.createdAt)}</span></span>
            <span className="tnum">{inr(p.amount)}</span><Status value={p.status} /><RiskPill score={p.risk?.score} />
          </Link></li>
        ))}</ul>
      </Panel>}
      {tab === "invoices" && <Panel bodyClassName="p-0">{data.invoices.length === 0 ? <p className="p-4 text-[13px] text-muted">No invoices for this customer.</p> : (
        <ul className="divide-y divide-line">{data.invoices.map((i) => <li key={i.id}><Link href={`/dashboard/invoices/${i.id}`} className="flex items-center justify-between gap-4 px-4 py-2.5 text-[13px] hover:bg-white/3"><Mono>{i.number}</Mono><span className="text-xs text-faint">{date(i.issuedAt)}</span><span className="tnum">{inr(i.total)}</span><Status value={i.status} /></Link></li>)}</ul>
      )}</Panel>}
      {tab === "subscriptions" && <Panel bodyClassName="p-0">{data.subscriptions.length === 0 ? <p className="p-4 text-[13px] text-muted">Not subscribed to any plan.</p> : (
        <ul className="divide-y divide-line">{data.subscriptions.map((s) => <li key={s.id}><Link href={`/dashboard/subscriptions/${s.id}`} className="flex items-center justify-between gap-4 px-4 py-2.5 text-[13px] hover:bg-white/3"><span>{s.plan.name} · {inr(s.plan.amount)}/{s.plan.cycle === "YEARLY" ? "yr" : "mo"}</span><span className="text-xs text-faint">since {date(s.startedAt)}</span><Status value={s.status} /></Link></li>)}</ul>
      )}</Panel>}
      {tab === "refunds" && <Panel bodyClassName="p-0">{data.refunds.length === 0 ? <p className="p-4 text-[13px] text-muted">No refunds.</p> : (
        <ul className="divide-y divide-line">{data.refunds.map((r) => <li key={r.id}><Link href={`/dashboard/payments/${r.paymentId}`} className="flex items-center justify-between gap-4 px-4 py-2.5 text-[13px] hover:bg-white/3"><span className="min-w-0 truncate">{r.reason}</span><span className="text-xs text-faint">{date(r.createdAt)}</span><span className="tnum">{inr(r.amount)}</span><Status value={r.status} /></Link></li>)}</ul>
      )}</Panel>}
      {tab === "activity" && <Panel bodyClassName="p-0"><ActivityList items={activity} /></Panel>}
    </>
  );
}

function ActivityList({ items }: { items: { at: string; text: string; tone: string; href?: string }[] }) {
  const dot: Record<string, string> = { ok: "bg-ok", bad: "bg-bad", warn: "bg-warn", info: "bg-info", neutral: "bg-faint" };
  return (
    <ol className="divide-y divide-line">
      {items.map((e, i) => {
        const body = <><span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", dot[e.tone])} /><span className="min-w-0 flex-1 text-[13px]">{e.text}</span><span className="shrink-0 text-xs text-faint tnum">{ago(e.at)}</span></>;
        return <li key={i}>{e.href ? <Link href={e.href} className="flex gap-3 px-4 py-2.5 hover:bg-white/3">{body}</Link> : <div className="flex gap-3 px-4 py-2.5">{body}</div>}</li>;
      })}
    </ol>
  );
}
