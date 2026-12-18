"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CustomerPicker, type PickedCustomer } from "@/components/app/customer-picker";
import { InvoicePreview } from "@/components/app/invoice-preview";
import { useCan, useMe } from "@/components/app/session";
import { PageHeader } from "@/components/app/shell";
import { Button, Field, Input, Panel, Select, Textarea } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { invalidate } from "@/hooks/use-api";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/stores/ui";

interface Line { name: string; hsn: string; quantity: string; price: string }
const blank = (): Line => ({ name: "", hsn: "", quantity: "1", price: "" });
const toPaise = (v: string) => Math.round(Number(v || 0) * 100);

export default function NewInvoicePage() {
  const me = useMe();
  const router = useRouter();
  const canWrite = useCan("invoices:write");
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [lines, setLines] = useState<Line[]>([{ name: "Handloom cotton bedsheet (king)", hsn: "6304", quantity: "10", price: "1850" }]);
  const [discount, setDiscount] = useState("");
  const [rate, setRate] = useState("18");
  const [due, setDue] = useState("30");
  const [notes, setNotes] = useState("Thank you for your business.");
  const [terms, setTerms] = useState("Net 30. Bank transfer to the account on this invoice.");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<"draft" | "send" | null>(null);

  if (!canWrite) return <ErrorState error={new ApiError(403, "FORBIDDEN", "Creating invoices needs the Finance, Admin or Owner role.")} />;

  const update = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const now = new Date();

  async function save(send: boolean) {
    const local: Record<string, string> = {};
    if (!customer) local.customer_id = "Choose who you're billing.";
    lines.forEach((l, i) => {
      if (!l.name.trim()) local[`items.${i}.name`] = "Name the item.";
      if (!/^\d{4,8}$/.test(l.hsn)) local[`items.${i}.hsn`] = "HSN is 4–8 digits.";
      if (!(toPaise(l.price) >= 100)) local[`items.${i}.unit_price`] = "At least ₹1.";
    });
    setErrors(local);
    if (Object.keys(local).length) return;
    setPending(send ? "send" : "draft");
    try {
      const res = await api<{ id: string; number: string }>("/invoices", {
        body: {
          customer_id: customer!.id, discount: toPaise(discount), tax_rate: Number(rate), due_in_days: Number(due), notes, terms, send,
          items: lines.map((l) => ({ name: l.name, hsn: l.hsn, quantity: Math.max(1, Math.round(Number(l.quantity))), unit_price: toPaise(l.price) })),
        },
      });
      invalidate("/invoices");
      toast({ tone: "ok", title: send ? "Invoice sent" : "Draft saved", detail: res.data.number });
      router.push(`/dashboard/invoices/${res.data.id}`);
    } catch (e) {
      const a = e as ApiError;
      setErrors(a.details?.length ? Object.fromEntries(a.details.map((d) => [d.field.replace(/^body\./, ""), d.message])) : { form: a.message });
    } finally { setPending(null); }
  }

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-xs text-faint"><Link href="/dashboard/invoices" className="hover:text-fg">Invoices</Link> / <span className="text-muted">New</span></nav>
      <PageHeader title="New invoice" description="The preview updates as you type and shows exactly what your customer receives."
        actions={<><Button onClick={() => save(false)} loading={pending === "draft"}>Save draft</Button><Button variant="primary" onClick={() => save(true)} loading={pending === "send"}>Send invoice</Button></>} />
      {errors.form && <div role="alert" className="mb-4 rounded-sm border border-bad/30 bg-bad-soft px-3 py-2 text-[13px] text-bad">{errors.form}</div>}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-4">
          <Panel title="Customer"><Field label="Bill to" htmlFor="icust" error={errors.customer_id}><CustomerPicker id="icust" value={customer} onChange={setCustomer} error={errors.customer_id} /></Field></Panel>
          <Panel title="Line items" actions={<Button size="sm" variant="ghost" onClick={() => setLines((l) => [...l, blank()])} disabled={lines.length >= 50}>Add item</Button>}>
            <ul className="grid gap-4">
              {lines.map((l, i) => (
                <li key={i} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_90px_70px_110px_auto] sm:items-start">
                  <Field label="Item" htmlFor={`n${i}`} error={errors[`items.${i}.name`]}><Input id={`n${i}`} value={l.name} onChange={(e) => update(i, { name: e.target.value })} /></Field>
                  <Field label="HSN" htmlFor={`h${i}`} error={errors[`items.${i}.hsn`]}><Input id={`h${i}`} inputMode="numeric" value={l.hsn} onChange={(e) => update(i, { hsn: e.target.value.replace(/\D/g, "").slice(0, 8) })} /></Field>
                  <Field label="Qty" htmlFor={`q${i}`}><Input id={`q${i}`} inputMode="numeric" value={l.quantity} onChange={(e) => update(i, { quantity: e.target.value.replace(/\D/g, "") })} /></Field>
                  <Field label="Rate (₹)" htmlFor={`p${i}`} error={errors[`items.${i}.unit_price`]}><Input id={`p${i}`} inputMode="decimal" value={l.price} onChange={(e) => update(i, { price: e.target.value.replace(/[^\d.]/g, "") })} /></Field>
                  <button type="button" onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))} disabled={lines.length === 1} aria-label={`Remove item ${i + 1}`} className="mt-6 h-9 rounded-sm px-2 text-xs text-faint hover:text-bad disabled:opacity-30">Remove</button>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Tax, discount and terms">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="GST rate" htmlFor="rate"><Select id="rate" value={rate} onChange={(e) => setRate(e.target.value)}>{["0", "5", "12", "18", "28"].map((r) => <option key={r} value={r}>{r}%</option>)}</Select></Field>
              <Field label="Discount (₹)" htmlFor="disc"><Input id="disc" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" /></Field>
              <Field label="Due in" htmlFor="due"><Select id="due" value={due} onChange={(e) => setDue(e.target.value)}>{["0", "7", "15", "30", "45", "60", "90"].map((d) => <option key={d} value={d}>{d === "0" ? "On receipt" : `${d} days`}</option>)}</Select></Field>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Notes" htmlFor="notes"><Textarea id="notes" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
              <Field label="Terms" htmlFor="terms"><Textarea id="terms" maxLength={500} value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>
            </div>
            <p className="mt-3 text-xs text-faint">GST is split into CGST and SGST when the customer is in Karnataka, and charged as IGST otherwise.</p>
          </Panel>
        </div>
        <div className="xl:sticky xl:top-20 xl:self-start">
          <InvoicePreview doc={{
            number: "Assigned when saved", status: "DRAFT", issuedAt: now.toISOString(), dueAt: new Date(now.getTime() + Number(due) * 86_400_000).toISOString(),
            merchant: { name: me.merchant.name, legalName: me.merchant.legalName, gstin: me.merchant.gstin, state: "Karnataka" },
            customer, discount: toPaise(discount), taxRate: Number(rate), amountPaid: 0, notes, terms,
            items: lines.map((l) => ({ name: l.name, hsn: l.hsn, quantity: Math.max(1, Number(l.quantity || 1)), unitPrice: toPaise(l.price) })),
          }} />
        </div>
      </div>
    </>
  );
}
