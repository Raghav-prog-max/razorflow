"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Blocks, type Answer } from "@/components/app/flow-blocks";
import { PageHeader } from "@/components/app/shell";
import { InsightCard } from "@/components/app/widgets";
import { Badge, Button, Panel, Spinner } from "@/components/ui/primitives";
import { useApi } from "@/hooks/use-api";
import { cn } from "@/lib/cn";
import type { Insight } from "@/lib/types";
import { useEnvironment } from "@/stores/environment";

interface Question { id: string; text: string }
interface Route { intent: string | null; confidence: number | null; via: string; alternatives?: { intent: string; confidence: number }[] }
interface Turn { id: number; question: string; route?: Route; steps: { label: string; at: number }[]; answer?: Answer; error?: string; ms?: number }
interface ModelsInfo { online: boolean; card: { risk?: { version: string; evaluation?: { model: { pr_auc: number } } }; outliers?: { version: string }; [k: string]: unknown } | null }

const MODELS = [
  ["Chargeback risk", "Gradient-boosted trees, calibrated"],
  ["Unusual payments", "Isolation Forest"],
  ["Failure spikes", "Binomial test, BH-corrected"],
  ["Volume forecast", "Ridge regression + bootstrap"],
  ["Customer segments", "k-means on RFM"],
  ["Question routing", "TF-IDF + logistic regression"],
];

/** Reads an SSE stream from a POST (EventSource can't POST), calling `on` per event. */
async function stream(body: unknown, environment: string, on: (event: string, data: unknown) => void, signal: AbortSignal) {
  const res = await fetch("/api/intelligence/ask", { method: "POST", headers: { "content-type": "application/json", "x-environment": environment }, body: JSON.stringify(body), signal, credentials: "same-origin" });
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => null);
    throw new Error(j?.error?.message ?? `Request failed (${res.status}).`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.+)$/m.exec(chunk)?.[1];
      const data = /^data: (.+)$/m.exec(chunk)?.[1];
      if (ev && data) on(ev, JSON.parse(data));
    }
  }
}

function FlowView() {
  const params = useSearchParams();
  const environment = useEnvironment((s) => s.environment);
  const questions = useApi<Question[]>("/intelligence/questions");
  const insights = useApi<Insight[]>("/intelligence/insights");
  const models = useApi<ModelsInfo>("/risk/model");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const qText = (id: string) => questions.data?.find((q) => q.id === id)?.text ?? id;

  const ask = useCallback(async (input: { intent?: string; text?: string }, label: string) => {
    ctrl.current?.abort();
    const c = new AbortController(); ctrl.current = c;
    const id = Date.now();
    setBusy(true);
    setTurns((t) => [...t, { id, question: label, steps: [] }]);
    const patch = (fn: (t: Turn) => Turn) => setTurns((ts) => ts.map((t) => (t.id === id ? fn(t) : t)));
    try {
      await stream(input, environment, (ev, data) => {
        if (ev === "route") patch((t) => ({ ...t, route: data as Route }));
        if (ev === "step") patch((t) => ({ ...t, steps: [...t.steps, data as { label: string; at: number }] }));
        if (ev === "answer") patch((t) => ({ ...t, answer: data as Answer }));
        if (ev === "error") patch((t) => ({ ...t, error: (data as { message: string }).message }));
        if (ev === "done") patch((t) => ({ ...t, ms: (data as { ms: number }).ms }));
      }, c.signal);
    } catch (e) {
      if ((e as Error).name !== "AbortError") patch((t) => ({ ...t, error: (e as Error).message }));
    } finally { setBusy(false); }
  }, [environment]);

  // Deep links from insight cards: /dashboard/flow?ask=forecast
  const asked = useRef(false);
  useEffect(() => {
    const intent = params.get("ask");
    if (intent && !asked.current && questions.data) { asked.current = true; void ask({ intent }, qText(intent)); }
  }, [params, questions.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns.length]);

  return (
    <>
      <PageHeader title="Flow models" description="Ask about your business. A small classifier picks the analysis; trained models and SQL compute the answer. No language model writes the numbers." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {turns.length === 0 && (
            <section aria-labelledby="ins" className="mb-5">
              <h2 id="ins" className="mb-2.5 text-[13px] font-medium">What the models noticed</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {insights.data ? insights.data.map((i) => <InsightCard key={i.id} insight={i} />) : Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-32" />)}
              </div>
            </section>
          )}

          <ol className="grid gap-6" aria-live="polite">
            {turns.map((t) => (
              <li key={t.id} className="grid gap-3">
                <div className="flex justify-end"><div className="max-w-[80%] rounded-md bg-raised px-3.5 py-2 text-[13.5px]">{t.question}</div></div>
                <div className="rounded-md border border-line bg-surface p-4">
                  {t.route && (
                    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-faint">
                      <span>Routed by {t.route.via}</span>
                      {t.route.intent && <Badge tone="accent">{t.route.intent.replace(/_/g, " ")}</Badge>}
                      {t.route.confidence !== null && t.route.confidence < 1 && <span className="tnum">{Math.round(t.route.confidence * 100)}% confident</span>}
                    </div>
                  )}
                  {!t.answer && !t.error && (
                    <ol className="grid gap-1.5">
                      <AnimatePresence initial={false}>
                        {t.steps.map((s, k) => (
                          <motion.li key={k} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-2 text-[13px] text-muted">
                            {k === t.steps.length - 1 ? <Spinner className="text-accent" /> : <span className="text-ok">✓</span>}{s.label}<span className="ml-auto text-[11px] text-faint tnum">{s.at} ms</span>
                          </motion.li>
                        ))}
                      </AnimatePresence>
                      {t.steps.length === 0 && <li className="flex items-center gap-2 text-[13px] text-muted"><Spinner className="text-accent" />Reading the question</li>}
                    </ol>
                  )}
                  {t.error && <p role="alert" className="text-[13px] text-bad">{t.error}</p>}
                  {t.answer && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
                      <h3 className="mb-3 text-[16px] font-semibold tracking-tight">{t.answer.title}</h3>
                      <Blocks blocks={t.answer.blocks} />
                      {t.steps.length > 0 && (
                        <details className="mt-4 text-xs text-faint"><summary className="cursor-pointer hover:text-muted">How this was worked out · {t.steps.length} steps{t.ms ? ` · ${(t.ms / 1000).toFixed(1)} s` : ""}</summary>
                          <ol className="mt-2 grid gap-1 pl-4">{t.steps.map((s, k) => <li key={k} className="list-decimal">{s.label}</li>)}</ol>
                          {t.answer.references.length > 0 && <p className="mt-2">Sources: {t.answer.references.join(" · ")}</p>}
                        </details>
                      )}
                      {(t.answer.actions.length > 0 || t.answer.followups.length > 0) && (
                        <div className="mt-4 flex flex-wrap gap-2">
                          {t.answer.actions.map((a) => <Link key={a.href} href={a.href} className="inline-flex h-7 items-center rounded-sm bg-fg px-2.5 text-xs font-medium text-bg">{a.label}</Link>)}
                          {t.answer.followups.slice(0, 3).map((f) => <button key={f} disabled={busy} onClick={() => ask({ intent: f }, qText(f))} className="h-7 rounded-sm border border-line-strong px-2.5 text-xs text-muted hover:text-fg disabled:opacity-50">{qText(f)}</button>)}
                        </div>
                      )}
                    </motion.div>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <div ref={end} />

          <form onSubmit={(e) => { e.preventDefault(); const q = text.trim(); if (q.length < 2 || busy) return; setText(""); void ask({ text: q }, q); }}
            className="sticky bottom-20 z-10 mt-5 rounded-md border border-line-strong bg-surface/95 p-2 shadow-pop backdrop-blur lg:bottom-4">
            <div className="flex gap-2">
              <label htmlFor="flow-q" className="sr-only">Ask a question</label>
              <input id="flow-q" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Why did payments fail today? Who are my best customers?" className="h-10 min-w-0 flex-1 bg-transparent px-2 text-[14px] outline-none placeholder:text-faint" />
              <Button variant="primary" type="submit" loading={busy} disabled={text.trim().length < 2}>Ask</Button>
            </div>
            <div className="no-scrollbar mt-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {(questions.data ?? []).map((q) => (
                <button key={q.id} type="button" disabled={busy} onClick={() => ask({ intent: q.id }, q.text)} className="h-7 shrink-0 rounded-[5px] border border-line px-2.5 text-xs text-muted hover:border-line-strong hover:text-fg disabled:opacity-50">{q.text}</button>
              ))}
            </div>
          </form>
        </div>

        <aside className="grid content-start gap-4">
          <Panel title="Models in use" description={models.data ? (models.data.online ? "Model service online" : "Model service offline: rules in use") : "Checking…"}>
            <ul className="grid gap-2.5">
              {MODELS.map(([n, k]) => (
                <li key={n} className="flex items-start justify-between gap-3 text-[13px]">
                  <span><span className="block">{n}</span><span className="text-xs text-faint">{k}</span></span>
                  <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", models.data?.online ? "bg-ok" : "bg-warn")} />
                </li>
              ))}
            </ul>
            {models.data?.card?.risk && <p className="mt-4 text-xs text-faint">Risk model {models.data.card.risk.version}. Holdout PR-AUC {models.data.card.risk.evaluation?.model.pr_auc.toFixed(3)}. <Link href="/dashboard/risk#model" className="text-accent hover:underline">Model card</Link></p>}
          </Panel>
          <Panel title="What it won't do">
            <p className="text-[12.5px] leading-relaxed text-muted">Flow only answers questions it has a tested analysis for. If the classifier isn’t confident, it says so and suggests one it can answer, instead of guessing.</p>
          </Panel>
        </aside>
      </div>
    </>
  );
}

export default function FlowPage() {
  return <Suspense><FlowView /></Suspense>;
}
