"use client";

import Link from "next/link";
import { useState } from "react";
import { DecisionBadge, Reasons } from "@/components/app/risk-meter";
import { useCan } from "@/components/app/session";
import { PageHeader } from "@/components/app/shell";
import { TimeChart, Legend } from "@/components/charts/time-chart";
import { Dialog } from "@/components/ui/dialog";
import { Badge, Button, Field, Mono, Panel, Segmented, Status, Textarea } from "@/components/ui/primitives";
import { ChartSkeleton, EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { invalidate, useApi } from "@/hooks/use-api";
import { useList } from "@/hooks/use-list";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, inr, inrShort, int, METHOD, pct } from "@/lib/format";
import { toast } from "@/stores/ui";

interface Overview {
  average_score: number; assessed_30d: number; fraud_attempts_30d: number; blocked_30d: number; manual_reviews_pending: number;
  chargebacks_30d: number; chargeback_amount_30d: number; velocity_flagged_7d: { payments: number; amount: number };
  daily: { day: string; blocked: number; review: number; chargebacks: number }[]; histogram: number[];
  top_reasons: { feature: string; label: string; count: number }[];
}
interface Reason { feature: string; label: string; contribution: number }
interface Case {
  id: string; paymentId: string; score: number; level: string; decision: string; reasons: Reason[]; modelVersion: string; reviewedBy: string | null; reviewedAt: string | null; createdAt: string;
  payment: { id: string; amount: number; methodType: string; status: string; createdAt: string; city: string | null; ipCity: string | null; ipCountry: string | null; deviceId: string | null; deviceVelocity: number; newDevice: boolean; customer: { id: string; name: string; createdAt: string } };
}
interface Outcome { threshold: number; flagged: number; precision: number | null; recall: number; chargeback_value_caught: number; good_payments_flagged: number }
interface Card {
  online: boolean; fallback: string;
  card: null | {
    risk: {
      version: string; trained_at: string; algorithm: string; label: string; split: string; thresholds: { review: number; block: number }; caveats: string[];
      training: { rows: number; chargebacks: number; period: [string, string] };
      evaluation: {
        holdout_rows: number; holdout_chargebacks: number; base_rate: number;
        model: { roc_auc: number; pr_auc: number; review: Outcome }; rules: { roc_auc: number; pr_auc: number; review: Outcome };
        budgets: { share: number; payments: number; model_recall: number; rules_recall: number; model_value_caught: number; rules_value_caught: number }[];
        importance: { feature: string; label: string; drop_in_pr_auc: number }[];
        calibration: { predicted: number; observed: number; n: number }[];
      };
    };
    outliers?: { version: string; algorithm: string; rows: number };
  };
}

const BANDS = ["0–9", "10–19", "20–29", "30–39", "40–49", "50–59", "60–69", "70–79", "80–89", "90–100"];

function ReviewDialog({ c, onClose, onDone }: { c: Case | null; onClose: () => void; onDone: (id: string) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "refund" | null>(null);
  if (!c) return null;
  async function decide(outcome: "approve" | "refund") {
    setBusy(outcome);
    try {
      await api(`/risk/reviews/${c!.paymentId}`, { body: { outcome, note: note || undefined } });
      if (outcome === "refund" && c!.payment.status === "CAPTURED") {
        await api(`/payments/${c!.paymentId}/refunds`, { body: { amount: c!.payment.amount, reason: "Refunded after fraud review" } });
      }
      toast({ tone: "ok", title: outcome === "approve" ? "Payment approved" : "Payment refunded", detail: `${c!.paymentId} · ${inr(c!.payment.amount)}` });
      invalidate("/risk"); invalidate("/payments"); onDone(c!.id); setNote(""); onClose();
    } catch (e) { toast({ tone: "bad", title: "Review not saved", detail: (e as ApiError).message }); }
    finally { setBusy(null); }
  }
  const p = c.payment;
  const tenureMin = Math.round((+new Date(p.createdAt) - +new Date(p.customer.createdAt)) / 60000);
  return (
    <Dialog open onClose={onClose} side title={`Review ${c.paymentId}`} description={`${inr(p.amount)} by ${METHOD[p.methodType]} from ${p.customer.name}`}
      footer={<>
        <Button variant="danger" loading={busy === "refund"} disabled={!!busy} onClick={() => decide("refund")}>Refund {inr(p.amount)}</Button>
        <Button variant="primary" loading={busy === "approve"} disabled={!!busy} onClick={() => decide("approve")}>Approve</Button>
      </>}>
      <div className="grid gap-5">
        <div className="flex items-center gap-3"><span className={cn("text-3xl font-semibold tnum", c.score >= 85 ? "text-bad" : c.score >= 60 ? "text-warn" : "text-fg")}>{c.score}</span><div><DecisionBadge decision={c.decision} /><div className="mt-1 text-xs text-faint">{c.modelVersion}</div></div></div>
        <section><h3 className="mb-2 text-[13px] font-medium">Why it was held</h3><Reasons reasons={c.reasons} /></section>
        <section>
          <h3 className="mb-2 text-[13px] font-medium">Signals</h3>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
            {[
              ["Billing city", p.city ?? "—"], ["Request from", `${p.ipCity ?? "?"}, ${p.ipCountry ?? "?"}`],
              ["Device", p.deviceId ?? "—"], ["Device payments, 1 h", String(p.deviceVelocity)],
              ["New device", p.newDevice ? "Yes" : "No"], ["Customer age at payment", tenureMin < 120 ? `${tenureMin} min` : ago(p.customer.createdAt)],
            ].map(([k, v]) => <div key={k} className="flex flex-col-reverse"><dt className="text-xs text-faint">{k}</dt><dd className={cn(k === "Request from" && p.ipCountry && p.ipCountry !== "IN" && "text-bad")}>{v}</dd></div>)}
          </dl>
        </section>
        <Field label="Note for the audit log" htmlFor="rnote" hint="Optional. Who reviewed and when are recorded either way."><Textarea id="rnote" maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <p className="text-xs text-faint">Refunding returns the full amount now, before the cardholder can raise a chargeback and you pay the dispute fee. <Link href={`/dashboard/payments/${c.paymentId}`} className="text-accent hover:underline">Open the payment</Link></p>
      </div>
    </Dialog>
  );
}

function Queue() {
  const canReview = useCan("risk:review");
  const [state, setState] = useState<"pending" | "blocked" | "reviewed">("pending");
  const [open, setOpen] = useState<Case | null>(null);
  const { rows, setRows, loading, error, reload, hasMore, loadMore, loadingMore } = useList<Case>(`/risk/queue?state=${state}&limit=20`);
  return (
    <section className="rounded-md border border-line bg-surface" aria-labelledby="queue-h">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-3">
        <h2 id="queue-h" className="px-1 text-[14px] font-medium">Review queue</h2>
        <Segmented label="Queue" value={state} onChange={setState} options={[{ value: "pending", label: "Needs review" }, { value: "blocked", label: "Blocked" }, { value: "reviewed", label: "Reviewed" }]} />
      </div>
      {error ? <ErrorState error={error} retry={reload} /> : loading ? <TableSkeleton rows={5} cols={5} /> : rows.length === 0 ? (
        <EmptyState title={state === "pending" ? "Nothing waiting for review" : "Nothing here yet"} body={state === "pending" ? "Payments scoring between 60 and 84 are held here. The queue is clear." : "Payments appear here as the model and reviewers act on them."} />
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((c) => (
            <li key={c.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-4 px-4 py-3 sm:grid-cols-[auto_1fr_auto_auto]">
              <span className={cn("grid size-10 place-items-center rounded-md text-[15px] font-semibold tnum", c.score >= 85 ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn")}>{c.score}</span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[13px]"><Link href={`/dashboard/payments/${c.paymentId}`} className="hover:text-accent"><Mono>{c.paymentId}</Mono></Link><span className="tnum">{inr(c.payment.amount)}</span><Status value={c.payment.status} /></div>
                <div className="mt-0.5 truncate text-xs text-faint">{c.payment.customer.name} · {METHOD[c.payment.methodType]} · {c.reasons.slice(0, 3).map((r) => r.label).join(", ")} · {ago(c.createdAt)}</div>
              </div>
              <span className="hidden text-xs text-faint sm:block">{c.reviewedBy ? `${c.reviewedBy}, ${ago(c.reviewedAt!)}` : c.modelVersion}</span>
              {state === "pending" && canReview ? <Button size="sm" onClick={() => setOpen(c)}>Review</Button> : <DecisionBadge decision={c.decision} />}
            </li>
          ))}
        </ul>
      )}
      {hasMore && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={loadMore} loading={loadingMore}>Load more</Button></div>}
      <ReviewDialog c={open} onClose={() => setOpen(null)} onDone={(id) => setRows((r) => r.filter((x) => x.id !== id))} />
    </section>
  );
}

function ModelCard() {
  const { data, error, reload } = useApi<Card>("/risk/model");
  if (error) return <Panel title="Model card"><ErrorState error={error} retry={reload} /></Panel>;
  if (!data) return <ChartSkeleton />;
  if (!data.online || !data.card) return <Panel title="Model card"><p className="text-[13px] text-muted">The model service is offline. Payments are being scored by the fallback rules ({data.fallback}) until it returns.</p></Panel>;
  const r = data.card.risk; const e = r.evaluation;
  const maxImp = Math.max(...e.importance.map((i) => i.drop_in_pr_auc));
  const cal = e.calibration;
  // Log axes from 0.01% to 100%: most payments score far below 1%, so a linear plot hides them.
  const lg = (v: number) => ((Math.log10(Math.max(v, 1e-4)) + 4) / 4) * 100;
  return (
    <section id="model" aria-labelledby="mc-h" className="scroll-mt-20 rounded-md border border-line bg-surface">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div><h2 id="mc-h" className="text-[14px] font-medium">Model card</h2><p className="text-xs text-faint">{r.algorithm}. Predicts: {r.label}.</p></div>
        <Badge tone="accent">{r.version}</Badge>
      </header>
      <div className="grid gap-px bg-line lg:grid-cols-3">
        <div className="bg-surface p-4">
          <h3 className="mb-3 text-[13px] font-medium">Against the rules it replaced</h3>
          <table className="w-full text-[13px] tnum">
            <thead className="text-xs text-faint"><tr><th className="py-1 text-left font-normal" /><th className="py-1 text-right font-normal">Model</th><th className="py-1 text-right font-normal">Rules</th></tr></thead>
            <tbody>
              {[
                ["PR-AUC", e.model.pr_auc.toFixed(3), e.rules.pr_auc.toFixed(3)], ["ROC-AUC", e.model.roc_auc.toFixed(3), e.rules.roc_auc.toFixed(3)],
                [`Precision at ${r.thresholds.review}`, pct(e.model.review.precision ?? 0), pct(e.rules.review.precision ?? 0)],
                [`Recall at ${r.thresholds.review}`, pct(e.model.review.recall), pct(e.rules.review.recall)],
                ["Good payments held", int(e.model.review.good_payments_flagged), int(e.rules.review.good_payments_flagged)],
                ["Chargebacks caught", inrShort(e.model.review.chargeback_value_caught), inrShort(e.rules.review.chargeback_value_caught)],
              ].map(([k, m, ru]) => <tr key={k} className="border-t border-line"><td className="py-1.5 text-muted">{k}</td><td className="py-1.5 text-right font-medium">{m}</td><td className="py-1.5 text-right text-muted">{ru}</td></tr>)}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-faint">Holdout of {int(e.holdout_rows)} newer payments with {e.holdout_chargebacks} chargebacks (base rate {pct(e.base_rate, 2)}). {r.split}.</p>
        </div>
        <div className="bg-surface p-4">
          <h3 className="mb-1 text-[13px] font-medium">If you can review only a few</h3>
          <p className="mb-3 text-xs text-faint">Share of chargebacks caught when reviewing the top-scored share of payments</p>
          <ul className="grid gap-3">
            {e.budgets.map((b) => (
              <li key={b.share}>
                <div className="mb-1 flex justify-between text-xs"><span className="text-muted">Top {pct(b.share, 1)} · {b.payments} payments</span><span className="tnum">{pct(b.model_recall)} vs {pct(b.rules_recall)}</span></div>
                <div className="relative h-2 rounded-full bg-white/5"><div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${b.model_recall * 100}%` }} /><div className="absolute inset-y-0 w-0.5 bg-fg/60" style={{ left: `${b.rules_recall * 100}%` }} title="Rules" /></div>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-4 text-[11px] text-faint"><span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-accent" />Model</span><span className="flex items-center gap-1.5"><span className="h-2.5 w-0.5 bg-fg/60" />Rules</span></div>
          <h3 className="mb-2 mt-5 text-[13px] font-medium">Calibration</h3>
          <svg viewBox="0 0 100 100" className="h-36 w-full" role="img" aria-label="Predicted against observed chargeback rate per score bucket">
            <line x1="0" y1="100" x2="100" y2="0" stroke="currentColor" className="text-white/15" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
            {cal.map((c, i) => <circle key={i} cx={lg(c.predicted)} cy={100 - lg(c.observed)} r="2.2" className="fill-accent" />)}
          </svg>
          <p className="text-xs text-faint">Each dot is a tenth of the holdout, on log axes from 0.01% to 100%. On the dashed line, a 2% score means 2% of those payments did charge back.</p>
        </div>
        <div className="bg-surface p-4">
          <h3 className="mb-1 text-[13px] font-medium">What the model relies on</h3>
          <p className="mb-3 text-xs text-faint">Drop in PR-AUC when each signal is shuffled</p>
          <ul className="grid gap-2">
            {e.importance.slice(0, 8).map((i) => (
              <li key={i.feature} className="grid grid-cols-[120px_1fr_44px] items-center gap-2 text-xs">
                <span className="truncate text-muted">{i.label}</span>
                <span className="h-1.5 rounded-full bg-white/5"><span className="block h-full rounded-full bg-accent/80" style={{ width: `${Math.max(1, (i.drop_in_pr_auc / maxImp) * 100)}%` }} /></span>
                <span className="text-right tnum text-faint">{i.drop_in_pr_auc.toFixed(3)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-faint">Trained {ago(r.trained_at)} on {int(r.training.rows)} payments with {r.training.chargebacks} chargebacks. Review at {r.thresholds.review}+, block at {r.thresholds.block}+.</p>
        </div>
      </div>
      <details className="border-t border-line px-4 py-3 text-[12.5px]">
        <summary className="cursor-pointer text-muted hover:text-fg">Known limits</summary>
        <ul className="mt-2 grid list-disc gap-1 pl-5 text-muted">{r.caveats.map((c) => <li key={c}>{c}</li>)}</ul>
      </details>
    </section>
  );
}

function RiskView() {
  const { data: o, error, reload } = useApi<Overview>("/risk/overview");
  const maxH = o ? Math.max(...o.histogram) : 1;
  return (
    <>
      <PageHeader title="Fraud & risk" description="Every payment is scored before it reaches the bank. High scores are blocked, the middle band waits for a person, and outcomes feed the next training run." />
      {error ? <Panel><ErrorState error={error} retry={reload} /></Panel> : (
        <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-3 xl:grid-cols-6">
          {[
            ["Scored, 30 days", o && int(o.assessed_30d)], ["Attempts stopped or held", o && int(o.fraud_attempts_30d)], ["Blocked", o && int(o.blocked_30d)],
            ["Waiting for review", o && int(o.manual_reviews_pending)], ["Chargebacks, 30 days", o && `${o.chargebacks_30d} · ${inrShort(o.chargeback_amount_30d)}`],
            ["Device bursts, 7 days", o && `${o.velocity_flagged_7d.payments} · ${inrShort(o.velocity_flagged_7d.amount)}`],
          ].map(([k, v]) => <div key={k as string} className="flex flex-col-reverse bg-surface px-4 py-3"><dt className="text-xs text-muted">{k}</dt><dd className={cn("text-lg font-semibold tnum", k === "Waiting for review" && o && o.manual_reviews_pending > 0 && "text-warn")}>{v ?? <span className="skeleton block h-5 w-16" />}</dd></div>)}
        </dl>
      )}
      <div className="mb-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Queue />
        <div className="grid content-start gap-4">
          <Panel title="Score distribution" description={o ? `30 days · average ${o.average_score.toFixed(1)}` : undefined}>
            {o ? (
              <div className="flex h-32 items-end gap-1" role="img" aria-label="Number of payments in each risk score band">
                {o.histogram.map((n, i) => (
                  <div key={i} className="flex h-full flex-1 flex-col items-center gap-1" title={`${BANDS[i]}: ${int(n)} payments`}>
                    <div className="relative w-full flex-1"><div className={cn("absolute inset-x-0 bottom-0 rounded-t-[3px]", i >= 8 ? "bg-bad" : i >= 6 ? "bg-warn" : "bg-accent/70")} style={{ height: `${Math.max(2, Math.sqrt(n / maxH) * 100)}%` }} /></div>
                    <span className="text-[9px] text-faint tnum">{i * 10}</span>
                  </div>
                ))}
              </div>
            ) : <div className="skeleton h-32" />}
            <p className="mt-2 text-[11px] text-faint">Square-root scale so the tail is visible. Amber is held for review, red is blocked.</p>
          </Panel>
          <Panel title="Most common reasons" description="Held or blocked payments, 30 days">
            {o ? <ul className="grid gap-2">{o.top_reasons.slice(0, 6).map((r) => (
              <li key={r.feature} className="grid grid-cols-[1fr_auto] gap-2 text-[13px]"><span className="text-muted">{r.label}</span><span className="tnum">{r.count}</span>
                <span className="col-span-2 h-1 rounded-full bg-white/5"><span className="block h-full rounded-full bg-warn/70" style={{ width: `${(r.count / o.top_reasons[0]!.count) * 100}%` }} /></span></li>
            ))}</ul> : <div className="skeleton h-40" />}
          </Panel>
        </div>
      </div>
      <Panel title="Decisions and chargebacks" description="Daily, last 30 days" actions={<Legend items={[{ name: "Blocked", color: "#f2555a" }, { name: "Held", color: "#f5b544" }, { name: "Chargebacks", color: "#8b93ff" }]} />} className="mb-4">
        {o ? <TimeChart title="Daily risk decisions" kind="bar" fmt="int" height={180} x={o.daily.map((d) => new Date(d.day).toLocaleDateString("en-IN", { day: "numeric", month: "short" }))}
          series={[{ name: "Blocked", color: "#f2555a", values: o.daily.map((d) => d.blocked) }, { name: "Held", color: "#f5b544", values: o.daily.map((d) => d.review) }, { name: "Chargebacks", color: "#8b93ff", values: o.daily.map((d) => d.chargebacks) }]} /> : <ChartSkeleton />}
      </Panel>
      <ModelCard />
    </>
  );
}

export default function RiskPage() {
  return <RiskView />;
}
