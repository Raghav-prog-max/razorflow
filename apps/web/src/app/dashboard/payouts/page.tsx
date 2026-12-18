"use client";

import { AnimatePresence, motion } from "framer-motion";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { Icon } from "@/components/app/icons";
import { useCan } from "@/components/app/session";
import { PageHeader } from "@/components/app/shell";
import { Dialog } from "@/components/ui/dialog";
import { Button, Field, Input, Mono, Segmented, Select, Status } from "@/components/ui/primitives";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { useList } from "@/hooks/use-list";
import { api, idempotencyKey, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { dateTime, inr, inrShort, int, titleCase } from "@/lib/format";
import { toast } from "@/stores/ui";

interface Payout { id: string; recipientName: string; accountLabel: string; ifsc: string | null; mode: string; amount: number; purpose: string; status: string; utr: string | null; failureReason: string | null; scheduledFor: string | null; createdAt: string; processedAt: string | null }
interface Meta { total: number; summary: Record<string, { count: number; amount: number }>; today: { count: number; amount: number } }

const STEPS = ["Recipient", "Amount", "Purpose", "Schedule", "Confirm"] as const;
const PURPOSES = [["vendor_payment", "Vendor payment"], ["refund", "Customer refund"], ["salary", "Salary"], ["cashback", "Cashback"], ["payout", "Seller payout"]] as const;

/** Recipient → amount → purpose → schedule → confirm. One Idempotency-Key per attempt, reused on retry. */
function CreatePayout({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (p: Payout) => void }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [type, setType] = useState<"bank" | "vpa">("bank");
  const [bank, setBank] = useState("");
  const [last4, setLast4] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [vpa, setVpa] = useState("");
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState("IMPS");
  const [purpose, setPurpose] = useState("vendor_payment");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const key = useRef(idempotencyKey());
  const paise = Math.round(Number(amount || 0) * 100);

  function check(s: number): string | null {
    if (s === 0) {
      if (name.trim().length < 2) return "Enter the recipient's name as it appears on their account.";
      if (type === "bank" && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return "IFSC is 4 letters, a zero, then 6 characters (e.g. HDFC0001234).";
      if (type === "bank" && (!/^\d{4}$/.test(last4) || bank.trim().length < 2)) return "Enter the bank and the account's last 4 digits.";
      if (type === "vpa" && !/^[\w.-]{2,64}@[a-z]{2,32}$/i.test(vpa)) return "Enter a UPI ID like name@bank.";
    }
    if (s === 1) {
      if (!(paise >= 100)) return "Enter at least ₹1.";
      if (mode === "UPI" && paise > 1_00_000_00) return "UPI payouts are capped at ₹1 lakh. Use IMPS or NEFT.";
      if (mode === "RTGS" && paise < 2_00_000_00) return "RTGS is for ₹2 lakh and above.";
    }
    if (s === 3 && when === "later" && !(at && new Date(at).getTime() > Date.now())) return "Pick a time in the future.";
    return null;
  }
  const next = () => { const e = check(step); setError(e); if (!e) setStep((s) => s + 1); };
  const reset = () => { setStep(0); setError(null); key.current = idempotencyKey(); setName(""); setAmount(""); setIfsc(""); setLast4(""); setBank(""); setVpa(""); };

  async function submit() {
    setPending(true); setError(null);
    try {
      const res = await api<Payout>("/payouts", {
        headers: { "Idempotency-Key": key.current },
        body: {
          recipient_name: name.trim(), amount: paise, purpose, mode: type === "vpa" ? "UPI" : mode,
          account: type === "vpa" ? { type, vpa } : { type, bank: bank.trim(), last4, ifsc },
          scheduled_for: when === "later" ? new Date(at).toISOString() : undefined,
        },
      });
      onCreated(res.data);
      toast({ tone: "ok", title: when === "later" ? "Payout scheduled" : "Payout sent", detail: `${inr(paise)} to ${name}` });
      reset(); onClose();
    } catch (e) { setError((e as ApiError).message); }
    finally { setPending(false); }
  }

  const modeNow = type === "vpa" ? "UPI" : mode;
  return (
    <Dialog open={open} onClose={() => { reset(); onClose(); }} title="Send a payout" description={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`}
      footer={<>
        {step > 0 && <Button variant="ghost" onClick={() => { setError(null); setStep((s) => s - 1); }}>Back</Button>}
        {step < STEPS.length - 1 ? <Button variant="primary" onClick={next}>Continue</Button> : <Button variant="primary" loading={pending} onClick={submit}>{when === "later" ? "Schedule" : "Send"} {inr(paise)}</Button>}
      </>}>
      <ol className="mb-5 grid grid-cols-5 gap-1" aria-label="Progress">
        {STEPS.map((s, i) => <li key={s} aria-current={i === step ? "step" : undefined} className={cn("h-1 rounded-full", i <= step ? "bg-accent" : "bg-white/8")} title={s} />)}
      </ol>
      {error && <div role="alert" className="mb-4 rounded-sm border border-bad/30 bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</div>}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.18 }} className="grid gap-4">
          {step === 0 && <>
            <Field label="Recipient name" htmlFor="rn"><Input id="rn" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Jaipur Block Printers" /></Field>
            <Segmented label="Account type" value={type} onChange={setType} options={[{ value: "bank", label: "Bank account" }, { value: "vpa", label: "UPI ID" }]} />
            {type === "bank" ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Bank" htmlFor="bk"><Input id="bk" value={bank} onChange={(e) => setBank(e.target.value)} placeholder="HDFC" /></Field>
                <Field label="Account last 4" htmlFor="l4"><Input id="l4" inputMode="numeric" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))} /></Field>
                <Field label="IFSC" htmlFor="ifsc"><Input id="ifsc" maxLength={11} value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase())} placeholder="HDFC0001234" /></Field>
              </div>
            ) : <Field label="UPI ID" htmlFor="vpa"><Input id="vpa" value={vpa} onChange={(e) => setVpa(e.target.value.trim())} placeholder="vendor@okhdfc" /></Field>}
            <p className="text-xs text-faint">For this demo only the last four digits are stored. A real integration would verify the account with a penny drop first.</p>
          </>}
          {step === 1 && <>
            <Field label="Amount (₹)" htmlFor="pamt"><Input id="pamt" autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="42,092" /></Field>
            {type === "bank" && <Field label="Transfer mode" htmlFor="mode" hint="IMPS is instant, any amount up to ₹5 lakh. NEFT settles in batches. RTGS is for ₹2 lakh and above.">
              <Select id="mode" value={mode} onChange={(e) => setMode(e.target.value)}>{["IMPS", "NEFT", "RTGS"].map((m) => <option key={m}>{m}</option>)}</Select>
            </Field>}
          </>}
          {step === 2 && <Field label="Purpose" htmlFor="purp" hint="Recorded for reconciliation and reported to the bank.">
            <Select id="purp" value={purpose} onChange={(e) => setPurpose(e.target.value)}>{PURPOSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          </Field>}
          {step === 3 && <>
            <Segmented label="When" value={when} onChange={setWhen} options={[{ value: "now", label: "Send now" }, { value: "later", label: "Schedule" }]} />
            {when === "later" && <Field label="Send at" htmlFor="at"><Input id="at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></Field>}
          </>}
          {step === 4 && (
            <dl className="divide-y divide-line rounded-sm border border-line">
              {[["To", name], ["Account", type === "vpa" ? vpa : `${bank} •• ${last4} · ${ifsc}`], ["Amount", inr(paise, { decimals: true })], ["Mode", modeNow], ["Purpose", PURPOSES.find((p) => p[0] === purpose)![1]], ["When", when === "now" ? "Immediately" : dateTime(new Date(at))]].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 px-3 py-2 text-[13px]"><dt className="text-muted">{k}</dt><dd className="truncate text-right">{v}</dd></div>
              ))}
            </dl>
          )}
        </motion.div>
      </AnimatePresence>
    </Dialog>
  );
}

function PayoutsView() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const canWrite = useCan("payouts:write");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(params.get("new") === "1");
  const focus = params.get("focus");
  const { rows, setRows, meta, loading, error, reload, loadMore, hasMore, loadingMore } = useList<Payout, Meta>(`/payouts?limit=30${status ? `&status=${status}` : ""}`);
  const s = meta?.summary ?? {};
  const total = Object.values(s).reduce((a, x) => a + x.amount, 0);

  async function cancel(p: Payout) {
    try {
      await api(`/payouts/${p.id}/cancel`, { method: "POST", body: {} });
      setRows((r) => r.map((x) => (x.id === p.id ? { ...x, status: "FAILED", failureReason: "Cancelled before processing" } : x)));
      toast({ tone: "ok", title: "Payout cancelled", detail: `${inr(p.amount)} to ${p.recipientName} won't be sent.` });
    } catch (e) { toast({ tone: "bad", title: "Couldn't cancel", detail: (e as ApiError).message }); }
  }

  return (
    <>
      <PageHeader title="Payouts" description="Pay sellers, vendors and customers from your RazorFlow balance."
        actions={canWrite && <Button variant="primary" icon={<Icon name="plus" size={14} />} onClick={() => setOpen(true)}>Send payout</Button>} />
      {!error && <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-5">
        {[
          ["Paid out, all time", meta && inrShort(total)], ["Today", meta && `${meta.today.count} · ${inrShort(meta.today.amount)}`],
          ["Pending", meta && `${int((s.QUEUED?.count ?? 0) + (s.PROCESSING?.count ?? 0))} · ${inrShort((s.QUEUED?.amount ?? 0) + (s.PROCESSING?.amount ?? 0))}`],
          ["Completed", meta && int(s.PROCESSED?.count ?? 0)], ["Failed", meta && int(s.FAILED?.count ?? 0)],
        ].map(([k, v]) => <div key={k as string} className="flex flex-col-reverse bg-surface px-4 py-3"><dt className="text-xs text-muted">{k}</dt><dd className="text-lg font-semibold tnum">{v ?? <span className="skeleton block h-5 w-16" />}</dd></div>)}
      </dl>}
      <section className="rounded-md border border-line bg-surface">
        <div className="no-scrollbar overflow-x-auto border-b border-line p-3">
          <Segmented label="Payout state" value={status} onChange={setStatus} options={[{ value: "", label: "All" }, { value: "QUEUED", label: "Scheduled" }, { value: "PROCESSING", label: "Processing" }, { value: "PROCESSED", label: "Processed" }, { value: "FAILED", label: "Failed" }]} />
        </div>
        {error ? <ErrorState error={error} retry={reload} /> : loading ? <TableSkeleton rows={8} cols={6} /> : rows.length === 0 ? <EmptyState title="No payouts here" body="Payouts you send or schedule appear here with their bank reference." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[13px]">
              <thead className="text-left text-xs text-faint"><tr className="border-b border-line"><th className="px-4 py-2.5 font-normal">Recipient</th><th className="px-4 py-2.5 text-right font-normal">Amount</th><th className="px-4 py-2.5 font-normal">Bank / mode</th><th className="px-4 py-2.5 font-normal">Status</th><th className="px-4 py-2.5 font-normal">Reference</th><th className="px-4 py-2.5 text-right font-normal">Created</th><th className="px-2" /></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((p) => (
                  <tr key={p.id} className={focus === p.id ? "bg-accent/6" : undefined}>
                    <td className="px-4 py-2.5"><div>{p.recipientName}</div><div className="text-xs text-faint">{titleCase(p.purpose)}</div></td>
                    <td className="px-4 py-2.5 text-right tnum">{inr(p.amount)}</td>
                    <td className="px-4 py-2.5 text-muted"><Mono>{p.accountLabel}</Mono><div className="text-xs text-faint">{p.mode}{p.ifsc ? ` · ${p.ifsc}` : ""}</div></td>
                    <td className="px-4 py-2.5"><Status value={p.status} />{p.failureReason && <div className="mt-0.5 text-[11px] text-faint">{p.failureReason}</div>}{p.status === "QUEUED" && p.scheduledFor && <div className="mt-0.5 text-[11px] text-faint">for {dateTime(p.scheduledFor)}</div>}</td>
                    <td className="px-4 py-2.5"><Mono className="text-muted">{p.utr ? `UTR ${p.utr}` : p.id}</Mono></td>
                    <td className="px-4 py-2.5 text-right text-xs text-muted tnum">{dateTime(p.createdAt)}</td>
                    <td className="px-2">{p.status === "QUEUED" && canWrite && <Button size="sm" variant="ghost" onClick={() => cancel(p)}>Cancel</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hasMore && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={loadMore} loading={loadingMore}>Load more</Button></div>}
      </section>
      <CreatePayout open={open} onClose={() => { setOpen(false); if (params.get("new")) router.replace(path); }}
        onCreated={(p) => { setRows((r) => [p, ...r]); setTimeout(reload, 5000); }} />
    </>
  );
}

export default function PayoutsPage() {
  return <Suspense fallback={<TableSkeleton />}><PayoutsView /></Suspense>;
}
