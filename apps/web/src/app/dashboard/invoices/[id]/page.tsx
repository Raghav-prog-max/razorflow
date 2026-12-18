"use client";

import Link from "next/link";
import { use, useState } from "react";
import { InvoicePreview } from "@/components/app/invoice-preview";
import { useCan } from "@/components/app/session";
import { Button, Mono, Panel, Status } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { invalidate, useApi } from "@/hooks/use-api";
import { api, type ApiError } from "@/lib/api";
import { dateTime, inr, METHOD } from "@/lib/format";
import { toast } from "@/stores/ui";

interface Invoice {
  id: string; number: string; status: string; issuedAt: string; dueAt: string; subtotal: number; discount: number; taxRate: number; tax: number; total: number; amountPaid: number; notes: string; terms: string;
  customer: { id: string; name: string; email: string; city: string | null; state: string | null };
  items: { id: string; name: string; hsn: string; quantity: number; unitPrice: number }[];
  payments: { id: string; amount: number; status: string; createdAt: string; methodType: string }[];
  merchant: { name: string; legalName: string; gstin: string | null; state: string | null };
}

const STEPS = ["DRAFT", "SENT", "VIEWED", "PARTIALLY_PAID", "PAID"];

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, loading, reload } = useApi<Invoice>(`/invoices/${id}`);
  const canWrite = useCan("invoices:write");
  const [sending, setSending] = useState(false);
  if (error) return <Panel><ErrorState error={error} retry={reload} /></Panel>;
  if (loading || !data) return <div className="grid gap-4 lg:grid-cols-[1fr_320px]"><div className="skeleton h-[560px]" /><div className="skeleton h-64" /></div>;
  const i = data;
  const reached = i.status === "OVERDUE" ? (i.amountPaid > 0 ? 3 : 2) : STEPS.indexOf(i.status);

  async function send() {
    setSending(true);
    try {
      await api(`/invoices/${i.id}/send`, { method: "POST", body: {} });
      toast({ tone: "ok", title: "Invoice sent", detail: `${i.number} emailed to ${i.customer.email}` });
      invalidate("/invoices"); await reload();
    } catch (e) { toast({ tone: "bad", title: "Couldn't send", detail: (e as ApiError).message }); }
    finally { setSending(false); }
  }

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-xs text-faint"><Link href="/dashboard/invoices" className="hover:text-fg">Invoices</Link> / <span className="text-muted">{i.number}</span></nav>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><h1 className="font-mono text-[20px] font-medium">{i.number}</h1><Status value={i.status} /></div>
        <div className="flex gap-2">
          <Button onClick={() => window.print()}>Print or save PDF</Button>
          {i.status === "DRAFT" && canWrite && <Button variant="primary" loading={sending} onClick={send}>Send invoice</Button>}
        </div>
      </header>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <InvoicePreview doc={{ ...i, merchant: { ...i.merchant, state: i.merchant.state ?? "Karnataka" } }} />
        <aside className="grid content-start gap-4">
          <Panel title="Progress">
            <ol className="grid gap-2.5">
              {STEPS.map((s, k) => (
                <li key={s} className="flex items-center gap-2.5 text-[13px]">
                  <span className={k <= reached ? "size-2 rounded-full bg-ok" : "size-2 rounded-full bg-white/10"} />
                  <span className={k <= reached ? "text-fg" : "text-faint"}>{s === "PARTIALLY_PAID" ? "Partly paid" : s.charAt(0) + s.slice(1).toLowerCase()}</span>
                </li>
              ))}
              {i.status === "OVERDUE" && <li className="flex items-center gap-2.5 text-[13px] text-bad"><span className="size-2 rounded-full bg-bad" />Overdue since {dateTime(i.dueAt)}</li>}
            </ol>
          </Panel>
          <Panel title="Payments">
            {i.payments.length === 0 ? <p className="text-[13px] text-muted">No payments yet.</p> : (
              <ul className="divide-y divide-line">
                {i.payments.map((p) => (
                  <li key={p.id} className="py-2 text-[13px]">
                    <div className="flex justify-between"><Link href={`/dashboard/payments/${p.id}`} className="hover:text-accent"><Mono>{p.id}</Mono></Link><span className="tnum">{inr(p.amount)}</span></div>
                    <div className="mt-0.5 flex justify-between text-xs text-faint"><span>{METHOD[p.methodType]} · {dateTime(p.createdAt)}</span><Status value={p.status} /></div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Customer"><Link href={`/dashboard/customers/${i.customer.id}`} className="text-[13px] text-accent hover:underline">{i.customer.name}</Link><div className="text-xs text-faint">{i.customer.email}</div></Panel>
        </aside>
      </div>
    </>
  );
}
