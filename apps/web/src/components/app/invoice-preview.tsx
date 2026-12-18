import { date, inr } from "@/lib/format";

export interface InvoiceLine { name: string; hsn: string; quantity: number; unitPrice: number }
export interface InvoiceDoc {
  number: string; status: string; issuedAt: string; dueAt: string;
  merchant: { name: string; legalName: string; gstin: string | null; state: string };
  customer: { name: string; email: string; city?: string | null; state?: string | null } | null;
  items: InvoiceLine[]; discount: number; taxRate: number; amountPaid: number; notes: string; terms: string;
}

/** Same state as the merchant: CGST + SGST, half each. Different state: IGST. */
export function gstSplit(taxable: number, rate: number, merchantState: string, customerState?: string | null) {
  const tax = Math.round(taxable * (rate / 100));
  const intra = !customerState || customerState === merchantState;
  return intra ? { tax, lines: [[`CGST ${rate / 2}%`, Math.floor(tax / 2)], [`SGST ${rate / 2}%`, tax - Math.floor(tax / 2)]] as [string, number][] }
    : { tax, lines: [[`IGST ${rate}%`, tax]] as [string, number][] };
}

/** A tax invoice laid out the way a GST invoice must be: parties, GSTIN, HSN per line, tax split. */
export function InvoicePreview({ doc }: { doc: InvoiceDoc }) {
  const subtotal = doc.items.reduce((a, i) => a + i.quantity * i.unitPrice, 0);
  const taxable = Math.max(0, subtotal - doc.discount);
  const { tax, lines } = gstSplit(taxable, doc.taxRate, doc.merchant.state, doc.customer?.state);
  const total = taxable + tax;
  return (
    <article aria-label={`Invoice ${doc.number}`} className="rounded-md bg-[#f6f7f9] p-6 text-[12.5px] text-[#1b1e24] shadow-pop sm:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-black/10 pb-5">
        <div>
          <div className="text-[15px] font-semibold">{doc.merchant.legalName}</div>
          <div className="text-black/55">GSTIN {doc.merchant.gstin ?? "—"} · {doc.merchant.state}</div>
        </div>
        <div className="text-right">
          <div className="text-[11px] text-black/50">Tax invoice</div>
          <div className="font-mono text-[13px] font-medium">{doc.number}</div>
          <div className="mt-1 text-black/55">Issued {date(doc.issuedAt)}</div>
          <div className="text-black/55">Due {date(doc.dueAt)}</div>
        </div>
      </header>
      <div className="grid gap-1 py-5">
        <div className="text-[11px] text-black/50">Billed to</div>
        <div className="font-medium">{doc.customer?.name ?? "Choose a customer"}</div>
        {doc.customer && <div className="text-black/55">{doc.customer.email}{doc.customer.city ? ` · ${doc.customer.city}, ${doc.customer.state ?? ""}` : ""}</div>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px]">
          <thead className="text-left text-[11px] text-black/50">
            <tr className="border-b border-black/10"><th className="py-2 font-normal">Item</th><th className="py-2 font-normal">HSN</th><th className="py-2 text-right font-normal">Qty</th><th className="py-2 text-right font-normal">Rate</th><th className="py-2 text-right font-normal">Amount</th></tr>
          </thead>
          <tbody>
            {doc.items.map((i, k) => (
              <tr key={k} className="border-b border-black/5">
                <td className="py-2 pr-2">{i.name || <span className="text-black/35">Item name</span>}</td>
                <td className="py-2 font-mono text-[11px] text-black/55">{i.hsn || "—"}</td>
                <td className="py-2 text-right tnum">{i.quantity}</td>
                <td className="py-2 text-right tnum">{inr(i.unitPrice, { decimals: true })}</td>
                <td className="py-2 text-right tnum">{inr(i.quantity * i.unitPrice, { decimals: true })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="ml-auto mt-4 grid max-w-64 gap-1 tnum">
        <div className="flex justify-between"><dt className="text-black/55">Subtotal</dt><dd>{inr(subtotal, { decimals: true })}</dd></div>
        {doc.discount > 0 && <div className="flex justify-between"><dt className="text-black/55">Discount</dt><dd>−{inr(doc.discount, { decimals: true })}</dd></div>}
        {lines.map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-black/55">{k}</dt><dd>{inr(v, { decimals: true })}</dd></div>)}
        <div className="mt-1 flex justify-between border-t border-black/10 pt-2 text-[14px] font-semibold"><dt>Total</dt><dd>{inr(total, { decimals: true })}</dd></div>
        {doc.amountPaid > 0 && <div className="flex justify-between text-black/55"><dt>Paid</dt><dd>−{inr(doc.amountPaid, { decimals: true })}</dd></div>}
        {doc.amountPaid > 0 && <div className="flex justify-between font-medium"><dt>Balance due</dt><dd>{inr(Math.max(0, total - doc.amountPaid), { decimals: true })}</dd></div>}
      </dl>
      {(doc.notes || doc.terms) && (
        <footer className="mt-6 grid gap-3 border-t border-black/10 pt-4 text-black/60 sm:grid-cols-2">
          {doc.notes && <div><div className="text-[11px] text-black/45">Notes</div>{doc.notes}</div>}
          {doc.terms && <div><div className="text-[11px] text-black/45">Terms</div>{doc.terms}</div>}
        </footer>
      )}
    </article>
  );
}
