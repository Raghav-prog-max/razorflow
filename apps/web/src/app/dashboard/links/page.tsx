"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { CustomerPicker, type PickedCustomer } from "@/components/app/customer-picker";
import { Icon } from "@/components/app/icons";
import { Qr } from "@/components/app/qr";
import { useCan } from "@/components/app/session";
import { PageHeader } from "@/components/app/shell";
import { Dialog } from "@/components/ui/dialog";
import { Button, CopyButton, Field, Input, Mono, Segmented, Select, Status } from "@/components/ui/primitives";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { useList } from "@/hooks/use-list";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { date, inr, inrShort, int, pct } from "@/lib/format";
import { toast } from "@/stores/ui";

interface Link {
  id: string; amount: number; description: string; shortUrl: string; status: string; createdAt: string; expiresAt: string | null;
  customer: { id: string; name: string } | null; payment_count?: number; paid_count?: number;
}
type Summary = Record<string, { count: number; amount: number }>;

const STATES = [
  { value: "", label: "All" }, { value: "ACTIVE", label: "Active" }, { value: "PAID", label: "Paid" },
  { value: "EXPIRED", label: "Expired" }, { value: "CANCELLED", label: "Cancelled" },
];

function CreateLink({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (l: Link) => void }) {
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [days, setDays] = useState("7");
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [created, setCreated] = useState<Link | null>(null);
  const paise = Math.round(Number(amount || 0) * 100);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!(paise >= 100)) local.amount = "Enter at least ₹1.";
    if (!description.trim()) local.description = "Say what this link is for.";
    setErrors(local);
    if (Object.keys(local).length) return;
    setPending(true);
    try {
      const res = await api<Link>("/links", { body: { amount: paise, description, customer_id: customer?.id, expires_in_days: Number(days) } });
      setCreated(res.data);
      onCreated({ ...res.data, customer: customer ? { id: customer.id, name: customer.name } : null, payment_count: 0, paid_count: 0 });
      toast({ tone: "ok", title: "Payment link created", detail: res.data.shortUrl });
    } catch (err) {
      const a = err as ApiError;
      setErrors(a.details?.length ? Object.fromEntries(a.details.map((d) => [d.field.replace(/^body\./, ""), d.message])) : { form: a.message });
    } finally { setPending(false); }
  }
  const reset = () => { setCreated(null); setAmount(""); setDescription(""); setCustomer(null); setErrors({}); };
  const close = () => { reset(); onClose(); };
  const url = created ? `https://${created.shortUrl}` : "";

  return (
    <Dialog open={open} onClose={close} title={created ? "Link ready to share" : "Create a payment link"}
      description={created ? undefined : "Anyone with the link can pay it once, until it expires or you deactivate it."}
      footer={created ? <><Button variant="ghost" onClick={reset}>Create another</Button><Button variant="primary" onClick={close}>Done</Button></>
        : <><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" form="create-link" loading={pending}>Create link</Button></>}>
      {created ? (
        <div className="flex flex-col items-center gap-4 text-center">
          <Qr value={url} label={`QR code for ${created.shortUrl}`} />
          <div><div className="text-2xl font-semibold tnum">{inr(created.amount, { decimals: true })}</div><div className="text-[13px] text-muted">{created.description}</div></div>
          <div className="flex w-full items-center gap-2 rounded-sm border border-line bg-bg/60 px-3 py-2"><Mono className="truncate">{url}</Mono><CopyButton value={url} className="ml-auto" /></div>
          <ShareButtons link={created} />
        </div>
      ) : (
        <form id="create-link" onSubmit={submit} className="grid gap-4" noValidate>
          {errors.form && <div role="alert" className="rounded-sm border border-bad/30 bg-bad-soft px-3 py-2 text-[13px] text-bad">{errors.form}</div>}
          <Field label="Amount (₹)" htmlFor="lamt" error={errors.amount}><Input id="lamt" inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="4,250" /></Field>
          <Field label="What it's for" htmlFor="ldesc" error={errors.description}><Input id="ldesc" maxLength={140} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ceramic dinner set (16 pc)" /></Field>
          <Field label="Customer" htmlFor="lcust" hint="Leave empty to let anyone pay."><CustomerPicker id="lcust" optional value={customer} onChange={setCustomer} /></Field>
          <Field label="Expires after" htmlFor="ldays">
            <Select id="ldays" value={days} onChange={(e) => setDays(e.target.value)}>{["1", "3", "7", "14", "30", "90"].map((d) => <option key={d} value={d}>{d} day{d === "1" ? "" : "s"}</option>)}</Select>
          </Field>
        </form>
      )}
    </Dialog>
  );
}

function ShareButtons({ link }: { link: Link }) {
  const url = `https://${link.shortUrl}`;
  const text = `Pay ${inr(link.amount)} to Kesar Bazaar for ${link.description}: ${url}`;
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <a className="inline-flex h-8 items-center rounded-sm border border-line-strong px-3 text-[13px] hover:bg-white/5" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
      <a className="inline-flex h-8 items-center rounded-sm border border-line-strong px-3 text-[13px] hover:bg-white/5" href={`mailto:?subject=${encodeURIComponent("Payment request from Kesar Bazaar")}&body=${encodeURIComponent(text)}`}>Email</a>
      {typeof navigator !== "undefined" && "share" in navigator && (
        <Button size="md" onClick={() => navigator.share({ title: "Payment link", text, url }).catch(() => {})}>More…</Button>
      )}
    </div>
  );
}

function LinksView() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const canWrite = useCan("links:write");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(params.get("new") === "1");
  const [share, setShare] = useState<Link | null>(null);
  const focus = params.get("focus");
  const { rows, setRows, meta, loading, error, reload, loadMore, hasMore, loadingMore } = useList<Link, { total: number; summary: Summary }>(`/links?limit=30${status ? `&status=${status}` : ""}`);
  const s = meta?.summary ?? {};
  const totalCount = Object.values(s).reduce((a, x) => a + x.count, 0);
  const paid = s.PAID?.count ?? 0;
  const closed = paid + (s.EXPIRED?.count ?? 0) + (s.CANCELLED?.count ?? 0);

  async function deactivate(l: Link) {
    try {
      await api(`/links/${l.id}/cancel`, { method: "POST", body: {} });
      setRows((r) => r.map((x) => (x.id === l.id ? { ...x, status: "CANCELLED" } : x)));
      toast({ tone: "ok", title: "Link deactivated", detail: `${l.shortUrl} can no longer be paid.` });
    } catch (e) { toast({ tone: "bad", title: "Couldn't deactivate", detail: (e as ApiError).message }); }
  }

  return (
    <>
      <PageHeader title="Payment links" description="Ask for money over WhatsApp, email or SMS without building a checkout."
        actions={canWrite && <Button variant="primary" icon={<Icon name="plus" size={14} />} onClick={() => setOpen(true)}>Create link</Button>} />

      <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-4">
        {[
          ["Active links", meta ? `${int(s.ACTIVE?.count ?? 0)} · ${inrShort(s.ACTIVE?.amount ?? 0)}` : ""],
          ["Collected through links", meta ? inrShort(s.PAID?.amount ?? 0) : ""],
          ["Paid before expiry", meta ? (closed ? pct(paid / closed) : "—") : ""],
          ["Links created", meta ? int(totalCount) : ""],
        ].map(([k, v]) => (
          <div key={k} className="flex flex-col-reverse bg-surface px-4 py-3"><dt className="text-xs text-muted">{k}</dt><dd className="text-lg font-semibold tnum">{v || <span className="skeleton block h-5 w-20" />}</dd></div>
        ))}
      </dl>

      <section className="rounded-md border border-line bg-surface">
        <div className="no-scrollbar overflow-x-auto border-b border-line p-3"><Segmented label="Link state" value={status} onChange={setStatus} options={STATES} /></div>
        {error ? <ErrorState error={error} retry={reload} /> : loading ? <TableSkeleton rows={8} cols={5} /> : rows.length === 0 ? (
          <EmptyState title="No links here" body="Create a link to collect a payment without a website." action={canWrite ? <Button size="sm" onClick={() => setOpen(true)}>Create link</Button> : undefined} />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((l) => (
              <li key={l.id} className={cn("grid gap-3 px-4 py-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_110px_110px_auto] md:items-center", focus === l.id && "bg-accent/6")}>
                <div className="min-w-0">
                  <div className="truncate text-[13.5px]">{l.description}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-faint"><Mono>{l.shortUrl}</Mono><CopyButton value={`https://${l.shortUrl}`} /></div>
                </div>
                <div className="min-w-0 text-[13px] text-muted">
                  {l.customer?.name ?? "Anyone"}
                  <div className="text-xs text-faint">{l.status === "ACTIVE" && l.expiresAt ? `Expires ${date(l.expiresAt)}` : `Created ${date(l.createdAt)}`}</div>
                </div>
                <div className="text-[13.5px] tnum md:text-right">{inr(l.amount)}</div>
                <div className="md:text-right"><Status value={l.status} /><div className="mt-0.5 text-[11px] text-faint">{l.payment_count ?? 0} attempt{l.payment_count === 1 ? "" : "s"}</div></div>
                <div className="flex gap-1 md:justify-end">
                  {l.status === "ACTIVE" && <Button size="sm" variant="ghost" onClick={() => setShare(l)}>Share</Button>}
                  {l.status === "ACTIVE" && canWrite && <Button size="sm" variant="ghost" onClick={() => deactivate(l)}>Deactivate</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {hasMore && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={loadMore} loading={loadingMore}>Load more</Button></div>}
      </section>

      <CreateLink open={open} onClose={() => { setOpen(false); if (params.get("new")) router.replace(path); }} onCreated={(l) => setRows((r) => [l, ...r])} />
      <Dialog open={share !== null} onClose={() => setShare(null)} title="Share this link">
        {share && (
          <div className="flex flex-col items-center gap-4 text-center">
            <Qr value={`https://${share.shortUrl}`} label={`QR code for ${share.shortUrl}`} />
            <div className="text-[13px] text-muted">{share.description} · {inr(share.amount)}</div>
            <ShareButtons link={share} />
          </div>
        )}
      </Dialog>
    </>
  );
}

export default function LinksPage() {
  return <Suspense fallback={<TableSkeleton />}><LinksView /></Suspense>;
}
