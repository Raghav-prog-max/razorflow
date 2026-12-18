"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Badge, Button, CopyButton, Field, Input, Mono, Segmented, Select, Status } from "@/components/ui/primitives";
import { useDebounced } from "@/hooks/misc";
import { invalidate } from "@/hooks/use-api";
import { api, idempotencyKey, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { inr, METHOD } from "@/lib/format";
import { useEnvironment } from "@/stores/environment";
import { toast } from "@/stores/ui";
import { Qr } from "./qr";

interface Customer { id: string; name: string; email: string; city?: string }
interface Created {
  id: string; status: string; amount: number; methodType: string; failureReason: string | null; latencyMs: number | null;
  risk?: { score: number; level: string; decision: string; modelVersion?: string } | null;
}

const METHODS = ["UPI", "CARD", "NETBANKING", "WALLET"] as const;

function CustomerPicker({ value, onChange, error }: { value: Customer | null; onChange: (c: Customer | null) => void; error?: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Customer[]>([]);
  const [active, setActive] = useState(0);
  const debounced = useDebounced(q, 200);
  const environment = useEnvironment((s) => s.environment);
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    api<Customer[]>(`/customers?limit=8${debounced ? `&q=${encodeURIComponent(debounced)}` : ""}`, { signal: ctrl.signal, environment })
      .then((r) => { setItems(r.data); setActive(0); })
      .catch(() => {});
    return () => ctrl.abort();
  }, [debounced, open, environment]);

  if (value) {
    return (
      <div className="flex h-9 items-center justify-between rounded-sm border border-line-strong bg-surface px-3 text-[13px]">
        <span className="truncate">{value.name} <span className="text-faint">{value.email}</span></span>
        <button type="button" onClick={() => onChange(null)} className="text-xs text-muted hover:text-fg">Change</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Input
        id="customer" role="combobox" aria-expanded={open} aria-controls="cust-list" aria-invalid={Boolean(error)} autoComplete="off"
        placeholder="Search by name or email" value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          if (e.key === "Enter" && items[active]) { e.preventDefault(); onChange(items[active]!); setOpen(false); }
        }}
      />
      {open && items.length > 0 && (
        <ul id="cust-list" role="listbox" className="absolute inset-x-0 top-10 z-10 max-h-60 overflow-y-auto rounded-sm border border-line-strong bg-overlay p-1 shadow-pop">
          {items.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === active} onMouseDown={() => { onChange(c); setOpen(false); }} onMouseMove={() => setActive(i)}
              className={cn("cursor-pointer rounded-[4px] px-2.5 py-1.5 text-[13px]", i === active && "bg-white/7")}>
              {c.name} <span className="text-xs text-faint">{c.email}{c.city ? ` · ${c.city}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Create a payment from the dashboard. The right side previews, as you type, the
 * exact API request this form will send, and after creation shows the checkout
 * link, a UPI QR and the result the API returned.
 */
export function CreatePayment({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated?: () => void }) {
  const environment = useEnvironment((s) => s.environment);
  const [amount, setAmount] = useState("");
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [method, setMethod] = useState<(typeof METHODS)[number]>("UPI");
  const [description, setDescription] = useState("");
  const [capture, setCapture] = useState<"automatic" | "manual">("automatic");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const key = useRef(idempotencyKey());

  useEffect(() => {
    if (!open) return;
    setCreated(null); setErrors({}); setFormError(null); key.current = idempotencyKey();
  }, [open]);

  const paise = Math.round(Number(amount || 0) * 100);
  const body = useMemo(() => ({ amount: paise, currency: "INR", customer_id: customer?.id ?? "cus_…", method, description: description || "…", capture }), [paise, customer, method, description, capture]);
  const curl = `curl -X POST https://api.razorflow.dev/v1/payments \\
  -u rf_${environment.toLowerCase()}_••••••••: \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: ${key.current}" \\
  -d '${JSON.stringify(body, null, 2).replace(/\n/g, "\n  ")}'`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!(paise >= 100)) local.amount = "Enter at least ₹1.";
    if (paise > 5_00_000_00) local.amount = "The most a single payment can be is ₹5,00,000.";
    if (!customer) local.customer_id = "Choose who is paying.";
    if (!description.trim()) local.description = "Say what the payment is for; customers see this.";
    setErrors(local);
    if (Object.keys(local).length) return;
    setPending(true); setFormError(null);
    try {
      // The same key is reused if this click is retried, so a timeout can't create two payments.
      const res = await api<Created>("/payments", { body: { ...body, customer_id: customer!.id }, headers: { "Idempotency-Key": key.current } });
      setCreated(res.data);
      invalidate("/payments"); invalidate("/analytics");
      onCreated?.();
      toast({ tone: res.data.status === "FAILED" ? "bad" : "ok", title: res.data.status === "FAILED" ? "Payment failed" : "Payment created", detail: `${res.data.id} · ${inr(res.data.amount)}` });
    } catch (err) {
      const a = err as ApiError;
      if (a.details?.length) setErrors(Object.fromEntries(a.details.map((d) => [d.field.replace(/^body\./, ""), d.message])));
      else setFormError(a.message);
    } finally { setPending(false); }
  }

  const checkoutUrl = created ? `https://rzf.lk/pay/${created.id}` : "";
  const upi = created ? `upi://pay?pa=kesarbazaar@rzf&pn=${encodeURIComponent("Kesar Bazaar")}&am=${(created.amount / 100).toFixed(2)}&cu=INR&tr=${created.id}` : "";

  return (
    <Dialog open={open} onClose={onClose} side title={created ? "Payment created" : "Create a payment"}
      description={environment === "TEST" ? "Test mode: an amount ending in ₹0.13 always fails, so you can see a decline." : "Live mode: this charges the customer's saved method."}
      className="sm:max-w-3xl"
      footer={created ? (
        <>
          <Button variant="ghost" onClick={() => { setCreated(null); key.current = idempotencyKey(); setAmount(""); setDescription(""); }}>Create another</Button>
          <Link href={`/dashboard/payments/${created.id}`} className="inline-flex h-8.5 items-center rounded-sm bg-fg px-3.5 text-[13px] font-medium text-bg">Open payment</Link>
        </>
      ) : (
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="create-payment" loading={pending}>Create payment{paise >= 100 ? ` of ${inr(paise, { decimals: true })}` : ""}</Button>
        </>
      )}
    >
      {created ? (
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div className="grid min-w-0 content-start gap-4">
            <div className="rounded-md border border-line bg-bg/50 p-4">
              <div className="flex items-center justify-between"><Mono>{created.id}</Mono><Status value={created.status} /></div>
              <div className="mt-2 text-2xl font-semibold tnum">{inr(created.amount, { decimals: true })}</div>
              <div className="mt-1 text-xs text-muted">{METHOD[created.methodType]} · {created.latencyMs ?? "—"} ms{created.risk ? ` · risk ${created.risk.score}/100 (${created.risk.level.toLowerCase()})` : ""}</div>
              {created.failureReason && <div className="mt-2 text-[13px] text-bad">{created.failureReason}</div>}
            </div>
            <Field label="Checkout link">
              <div className="flex items-center gap-2 rounded-sm border border-line bg-surface px-3 py-2"><Mono className="truncate">{checkoutUrl}</Mono><CopyButton value={checkoutUrl} className="ml-auto" /></div>
            </Field>
            <Field label="UPI intent" hint="Encoded in the QR. Any UPI app can read it; the payee is the demo merchant's handle.">
              <div className="flex items-center gap-2 rounded-sm border border-line bg-surface px-3 py-2"><Mono className="truncate text-muted">{upi}</Mono><CopyButton value={upi} className="ml-auto" /></div>
            </Field>
          </div>
          <div className="justify-self-center"><Qr value={upi} label={`UPI QR code for ${inr(created.amount)}`} /></div>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <form id="create-payment" onSubmit={submit} className="grid content-start gap-4" noValidate>
            {formError && <div role="alert" className="rounded-sm border border-bad/30 bg-bad-soft px-3 py-2 text-[13px] text-bad">{formError}</div>}
            <Field label="Amount (₹)" htmlFor="amount" error={errors.amount}>
              <Input id="amount" inputMode="decimal" placeholder="2,499.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} aria-invalid={Boolean(errors.amount)} autoFocus />
            </Field>
            <Field label="Customer" htmlFor="customer" error={errors.customer_id}><CustomerPicker value={customer} onChange={setCustomer} error={errors.customer_id} /></Field>
            <Field label="Method" htmlFor="method">
              <Select id="method" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>{METHODS.map((m) => <option key={m} value={m}>{METHOD[m]}</option>)}</Select>
            </Field>
            <Field label="Description" htmlFor="desc" error={errors.description} hint="Shown to the customer and on their statement.">
              <Input id="desc" maxLength={140} placeholder="Handloom saree, order KB/2026/1182" value={description} onChange={(e) => setDescription(e.target.value)} aria-invalid={Boolean(errors.description)} />
            </Field>
            <Field label="Capture">
              <Segmented label="Capture" value={capture} onChange={setCapture} options={[{ value: "automatic", label: "Capture now" }, { value: "manual", label: "Authorise only" }]} />
            </Field>
          </form>
          <div className="grid content-start gap-3">
            <div className="rounded-md border border-line bg-bg/60 p-4">
              <div className="text-[11px] text-faint">What the customer sees</div>
              <div className="mt-3 flex items-center justify-between"><span className="text-[13px] font-medium">Kesar Bazaar</span><Badge tone={environment === "TEST" ? "warn" : "ok"}>{environment === "TEST" ? "Test" : "Live"}</Badge></div>
              <div className="mt-3 text-[26px] font-semibold tracking-tight tnum">{inr(paise, { decimals: true })}</div>
              <div className="mt-1 truncate text-xs text-muted">{description || "Description appears here"}</div>
              <div className="mt-4 flex h-9 items-center justify-center rounded-sm bg-accent text-[13px] font-medium text-bg">Pay with {METHOD[method]}</div>
            </div>
            <div className="overflow-hidden rounded-md border border-line">
              <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-[11px] text-faint">The request this sends<CopyButton value={curl} /></div>
              <pre className="max-h-64 overflow-auto bg-bg/60 p-3 font-mono text-[11.5px] leading-relaxed text-muted"><code>{curl}</code></pre>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
