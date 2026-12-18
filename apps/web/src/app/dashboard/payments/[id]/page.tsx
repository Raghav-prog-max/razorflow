"use client";

import Link from "next/link";
import { use, useState } from "react";
import { Json } from "@/components/app/json";
import { DecisionBadge, Reasons, RiskGauge, type Reason } from "@/components/app/risk-meter";
import { useCan } from "@/components/app/session";
import { Dialog } from "@/components/ui/dialog";
import { Badge, Button, CopyButton, Field, Input, Mono, Panel, Segmented, Status } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { invalidate, useApi } from "@/hooks/use-api";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { dateTime, inr, METHOD, time } from "@/lib/format";
import { toast } from "@/stores/ui";

interface Detail {
  payment: {
    id: string; environment: string; methodType: string; bank: string | null; amount: number; fee: number; tax: number; status: string; failureReason: string | null;
    description: string | null; city: string | null; state: string | null; deviceId: string | null; newDevice: boolean; ipCity: string | null; ipCountry: string | null;
    deviceVelocity: number; chargebackAt: string | null; latencyMs: number | null; captureMode: string; settlementId: string | null; createdAt: string; metadata: { channel?: string } | null;
    customer: { id: string; name: string; email: string; phone: string | null; city: string | null; createdAt: string } | null;
    method: { type: string; label: string; network: string | null; last4: string | null; bank: string | null } | null;
    order: { id: string; receipt: string; status: string } | null;
    risk: { score: number; level: string; decision: string; reasons: Reason[]; modelVersion: string; reviewedBy: string | null; reviewedAt: string | null } | null;
    refunds: { id: string; amount: number; reason: string; status: string; createdAt: string }[];
    link: { id: string; shortUrl: string } | null; invoice: { id: string; number: string } | null; subscription: { id: string } | null;
  };
  timeline: { key: string; label: string; at: string | null; state: "done" | "failed" | "pending" | "skipped"; detail?: string }[];
  inspector: { request: { method: string; path: string; headers: Record<string, string>; body: unknown }; response: { status: number; latency_ms: number; headers: Record<string, string>; body: unknown } };
  webhooks: { id: string; type: string; payload: unknown; createdAt: string; endpoint: { url: string }; attempts: { id: string; attempt: number; httpStatus: number | null; latencyMs: number | null; response: string | null; createdAt: string }[] }[];
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-4 py-2 text-[13px]"><dt className="shrink-0 text-muted">{k}</dt><dd className="min-w-0 truncate text-right">{v}</dd></div>;
}

function Timeline({ items }: { items: Detail["timeline"] }) {
  return (
    <ol className="relative grid gap-0">
      {items.map((t, i) => (
        <li key={t.key} className="relative grid grid-cols-[20px_1fr_auto] gap-3 pb-4 last:pb-0">
          {i < items.length - 1 && <span aria-hidden className={cn("absolute left-[9px] top-5 bottom-0 w-px", t.state === "done" ? "bg-ok/40" : "bg-line-strong")} />}
          <span className={cn("mt-0.5 grid size-[19px] place-items-center rounded-full border text-[10px]",
            t.state === "done" ? "border-ok/50 bg-ok-soft text-ok" : t.state === "failed" ? "border-bad/50 bg-bad-soft text-bad" : "border-line-strong text-faint")}>
            {t.state === "done" ? "✓" : t.state === "failed" ? "×" : ""}
          </span>
          <div className="min-w-0"><div className={cn("text-[13px]", t.state === "pending" || t.state === "skipped" ? "text-faint" : "text-fg")}>{t.label}</div>{t.detail && <div className="text-xs text-faint">{t.detail}</div>}</div>
          <div className="text-right text-xs text-faint tnum">{t.at ? (t.state === "pending" ? `Due ${dateTime(t.at)}` : time(t.at)) : t.state === "pending" ? "Pending" : "—"}</div>
        </li>
      ))}
    </ol>
  );
}

function RefundDialog({ open, onClose, payment, onDone }: { open: boolean; onClose: () => void; payment: Detail["payment"]; onDone: () => void }) {
  const refunded = payment.refunds.reduce((a, r) => a + r.amount, 0);
  const left = payment.amount - refunded;
  const [amount, setAmount] = useState((left / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true); setError(null);
    try {
      await api(`/payments/${payment.id}/refunds`, { body: { amount: Math.round(Number(amount) * 100), reason } });
      toast({ tone: "ok", title: "Refund issued", detail: `${inr(Math.round(Number(amount) * 100), { decimals: true })} back to ${payment.customer?.name ?? "the customer"}` });
      invalidate("/payments"); invalidate("/ledger");
      onDone(); onClose();
    } catch (err) { setError((err as ApiError).message); } finally { setPending(false); }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Issue a refund" description={`Up to ${inr(left, { decimals: true })} can still be refunded. It goes back to the original ${METHOD[payment.methodType]} method.`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" type="submit" form="refund" loading={pending}>Issue refund</Button></>}>
      <form id="refund" onSubmit={submit} className="grid gap-4">
        {error && <div role="alert" className="rounded-sm border border-bad/30 bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</div>}
        <Field label="Amount (₹)" htmlFor="ramt"><Input id="ramt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
        <Field label="Reason" htmlFor="rreason" hint="Recorded in the audit log and sent to the customer."><Input id="rreason" required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Item out of stock" /></Field>
      </form>
    </Dialog>
  );
}

export default function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, loading, reload } = useApi<Detail>(`/payments/${id}`);
  const canRefund = useCan("refunds:write");
  const canCapture = useCan("payments:write");
  const [tab, setTab] = useState<"request" | "response" | "webhooks">("request");
  const [refund, setRefund] = useState(false);
  const [capturing, setCapturing] = useState(false);

  if (error) return <Panel><ErrorState error={error} retry={reload} /></Panel>;
  if (loading || !data) return <div className="grid gap-4"><div className="skeleton h-24" /><div className="grid gap-4 lg:grid-cols-3"><div className="skeleton h-80 lg:col-span-2" /><div className="skeleton h-80" /></div></div>;

  const p = data.payment;
  const refunded = p.refunds.reduce((a, r) => a + r.amount, 0);
  async function capture() {
    setCapturing(true);
    try {
      await api(`/payments/${p.id}/capture`, { method: "POST", body: {} });
      toast({ tone: "ok", title: "Payment captured", detail: `${inr(p.amount)} will settle on the next cycle.` });
      invalidate("/payments"); await reload();
    } catch (e) { toast({ tone: "bad", title: "Couldn't capture", detail: (e as ApiError).message }); }
    finally { setCapturing(false); }
  }

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-xs text-faint"><Link href="/dashboard/payments" className="hover:text-fg">Payments</Link> / <span className="text-muted">{p.id}</span></nav>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[30px] font-semibold tracking-[-0.03em] tnum">{inr(p.amount, { decimals: true })}</h1>
            <Status value={p.status} />
            {p.chargebackAt && <Badge tone="bad">Charged back {dateTime(p.chargebackAt)}</Badge>}
            {p.environment === "TEST" && <Badge tone="warn">Test</Badge>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
            <Mono>{p.id}</Mono><CopyButton value={p.id} />
            <span>· {p.description}</span>
          </div>
          {p.failureReason && <p className="mt-2 text-[13px] text-bad">{p.failureReason}</p>}
        </div>
        <div className="flex gap-2">
          {p.status === "AUTHORIZED" && canCapture && <Button variant="primary" loading={capturing} onClick={capture}>Capture {inr(p.amount)}</Button>}
          {p.status === "CAPTURED" && canRefund && refunded < p.amount && <Button onClick={() => setRefund(true)}>Refund</Button>}
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 content-start gap-4">
          <Panel title="Timeline"><Timeline items={data.timeline} /></Panel>
          <div className="grid gap-4 md:grid-cols-2">
            <Panel title="Payment">
              <dl className="divide-y divide-line">
                <Row k="Method" v={`${METHOD[p.methodType]}${p.method?.network ? ` · ${p.method.network}` : ""}`} />
                <Row k={p.methodType === "UPI" ? "VPA" : "Instrument"} v={p.method ? <Mono>{p.method.last4 && !p.method.label.includes(p.method.last4) ? `${p.method.label} •• ${p.method.last4}` : p.method.label}</Mono> : "—"} />
                <Row k="Bank" v={p.bank ?? "—"} />
                <Row k="Fee + GST" v={inr(p.fee + p.tax, { decimals: true })} />
                <Row k="Net to you" v={<span className="tnum">{inr(p.status === "CAPTURED" ? p.amount - p.fee - p.tax - refunded : 0, { decimals: true })}</span>} />
                <Row k="Gateway latency" v={p.latencyMs ? `${p.latencyMs} ms` : "—"} />
                <Row k="Capture" v={p.captureMode === "manual" ? "Manual" : "Automatic"} />
                <Row k="Settlement" v={p.settlementId ? <Mono>{p.settlementId}</Mono> : p.status === "CAPTURED" ? "Next cycle (T+2)" : "—"} />
                <Row k="Source" v={p.link ? <Link href={`/dashboard/links?focus=${p.link.id}`} className="text-accent">Payment link</Link> : p.invoice ? <Link href={`/dashboard/invoices/${p.invoice.id}`} className="text-accent">{p.invoice.number}</Link> : p.subscription ? <Link href={`/dashboard/subscriptions/${p.subscription.id}`} className="text-accent">Subscription renewal</Link> : p.metadata?.channel === "demo-simulator" ? "Demo simulator" : "Checkout"} />
              </dl>
            </Panel>
            <Panel title="Customer and device">
              <dl className="divide-y divide-line">
                <Row k="Customer" v={p.customer ? <Link href={`/dashboard/customers/${p.customer.id}`} className="text-accent hover:underline">{p.customer.name}</Link> : "Guest"} />
                <Row k="Email" v={p.customer?.email ?? "—"} />
                <Row k="Phone" v={p.customer?.phone ?? "—"} />
                <Row k="Billing city" v={p.city ?? "—"} />
                <Row k="IP location" v={<span className={p.ipCountry !== "IN" || (p.ipCity && p.ipCity !== p.city) ? "text-warn" : undefined}>{p.ipCity ?? "—"}, {p.ipCountry ?? "—"}</span>} />
                <Row k="Device" v={<><Mono>{p.deviceId ?? "—"}</Mono>{p.newDevice && <Badge tone="warn" className="ml-2">New</Badge>}</>} />
                <Row k="Payments from device, 1h" v={<span className={p.deviceVelocity >= 3 ? "text-bad" : undefined}>{p.deviceVelocity}</span>} />
                <Row k="Order" v={p.order ? <Mono>{p.order.receipt}</Mono> : "—"} />
              </dl>
            </Panel>
          </div>

          <Panel title="API inspector" description="The request that created this payment and what RazorFlow sent back"
            actions={<Segmented label="Inspector view" value={tab} onChange={setTab} options={[{ value: "request", label: "Request" }, { value: "response", label: "Response" }, { value: "webhooks", label: `Webhooks · ${data.webhooks.length}` }]} />}>
            {tab === "request" ? (
              <div className="grid gap-3">
                <div className="flex items-center gap-2 text-[13px]"><Badge tone="info">{data.inspector.request.method}</Badge><Mono>{data.inspector.request.path}</Mono></div>
                <Json value={data.inspector.request.headers} maxHeight={160} />
                <Json value={data.inspector.request.body} />
              </div>
            ) : tab === "response" ? (
              <div className="grid gap-3">
                <div className="flex items-center gap-2 text-[13px]"><Badge tone={data.inspector.response.status < 300 ? "ok" : "bad"}>{data.inspector.response.status}</Badge><span className="text-muted tnum">{data.inspector.response.latency_ms} ms</span></div>
                <Json value={data.inspector.response.headers} maxHeight={120} />
                <Json value={data.inspector.response.body} />
              </div>
            ) : data.webhooks.length === 0 ? <p className="text-[13px] text-muted">No webhook events were sent for this payment.</p> : (
              <ul className="grid gap-3">
                {data.webhooks.map((w) => (
                  <li key={w.id} className="rounded-sm border border-line p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span className="flex items-center gap-2"><Badge tone="accent">{w.type}</Badge><Mono className="text-faint">{w.id}</Mono></span>
                      <Link href={`/dashboard/developers/webhooks?event=${w.id}`} className="text-xs text-accent hover:underline">Open in inspector</Link>
                    </div>
                    <div className="mt-1 truncate text-xs text-faint">to {w.endpoint.url}</div>
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {w.attempts.map((a) => <li key={a.id}><Badge tone={a.httpStatus && a.httpStatus < 300 ? "ok" : "bad"} className="tnum">#{a.attempt} · {a.httpStatus ?? "timeout"} · {a.latencyMs ?? "—"}ms</Badge></li>)}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <aside className="grid content-start gap-4">
          {p.risk && (
            <Panel title="Risk assessment" description={p.risk.modelVersion}>
              <div className="flex flex-col items-center gap-2">
                <RiskGauge score={p.risk.score} />
                <DecisionBadge decision={p.risk.decision} />
                {p.risk.reviewedAt && <p className="text-xs text-faint">Reviewed by {p.risk.reviewedBy} · {dateTime(p.risk.reviewedAt)}</p>}
              </div>
              <div className="mt-5"><div className="mb-2 text-xs text-faint">Why this score</div><Reasons reasons={p.risk.reasons} /></div>
              <p className="mt-4 text-[11.5px] leading-relaxed text-faint">Score is the calibrated chance of a chargeback × 100. Reasons show how much each signal raised it. 60+ is held for review, 85+ is blocked.</p>
            </Panel>
          )}
          <Panel title={`Refunds${p.refunds.length ? ` · ${inr(refunded)}` : ""}`}>
            {p.refunds.length === 0 ? <p className="text-[13px] text-muted">No refunds.</p> : (
              <ul className="divide-y divide-line">
                {p.refunds.map((r) => (
                  <li key={r.id} className="py-2 text-[13px]">
                    <div className="flex justify-between"><span className="tnum">{inr(r.amount, { decimals: true })}</span><Status value={r.status} /></div>
                    <div className="text-xs text-faint">{r.reason} · {dateTime(r.createdAt)}</div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      </div>
      <RefundDialog open={refund} onClose={() => setRefund(false)} payment={p} onDone={reload} />
    </>
  );
}
