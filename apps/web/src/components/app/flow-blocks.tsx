"use client";

import Link from "next/link";
import { Legend, TimeChart, type Fmt } from "@/components/charts/time-chart";
import { Badge, Mono, Status } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import { ago, format, inr, signedPct } from "@/lib/format";
import { RiskPill } from "./payments-table";

export type Block =
  | { type: "text"; text: string }
  | { type: "metrics"; items: { label: string; value: number; format: Fmt; delta?: number | null; good?: "up" | "down" }[] }
  | { type: "chart"; kind: "bar" | "line" | "area"; title: string; x: string[]; series: { name: string; values: number[] }[]; format: Fmt; band?: { lo: number[]; hi: number[] } }
  | { type: "table"; title: string; columns: { key: string; label: string; format: Fmt }[]; rows: Record<string, string | number | null>[] }
  | { type: "payments"; title: string; rows: { id: string; amount: number; status: string; method: string; customer: string; at: string; score?: number; note?: string }[] }
  | { type: "evidence"; model: string; detail: string };

export interface Answer {
  intent: string | null; title: string; blocks: Block[]; references: string[]; followups: string[]; actions: { label: string; href: string }[];
}

/** Renders the structured blocks an analysis returns. Every number here came from a query or a model. */
export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <div className="grid gap-4">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "text":
            return <p key={i} className="max-w-[68ch] text-[14px] leading-relaxed text-fg/90">{b.text}</p>;
          case "metrics":
            return (
              <dl key={i} className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4">
                {b.items.map((m) => {
                  const good = m.delta === undefined || m.delta === null || !m.good ? null : (m.delta > 0) === (m.good === "up");
                  return (
                    <div key={m.label} className="flex flex-col-reverse bg-surface px-3 py-2.5">
                      <dt className="text-xs text-muted">{m.label}</dt>
                      <dd className="text-[17px] font-semibold tnum">
                        {format(m.value, m.format)}
                        {m.delta !== undefined && m.delta !== null && <span className={cn("ml-2 text-xs font-normal", good === null ? "text-faint" : good ? "text-ok" : "text-bad")}>{signedPct(m.delta)}</span>}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            );
          case "chart":
            return (
              <figure key={i} className="rounded-md border border-line bg-surface p-4">
                <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[13px] font-medium">{b.title}{b.series.length > 1 && <Legend items={b.series.map((s, k) => ({ name: s.name, ghost: k > 0 && b.kind !== "bar" }))} />}</figcaption>
                <TimeChart title={b.title} x={b.x} kind={b.kind} fmt={b.format} height={200} band={b.band}
                  series={b.series.map((s, k) => ({ name: s.name, values: s.values, ghost: k > 0 && b.kind !== "bar" && !b.band }))} />
              </figure>
            );
          case "table":
            return (
              <div key={i} className="overflow-hidden rounded-md border border-line bg-surface">
                <div className="border-b border-line px-4 py-2.5 text-[13px] font-medium">{b.title}</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead className="text-xs text-faint"><tr className="border-b border-line">{b.columns.map((c) => <th key={c.key} className={cn("px-4 py-2 font-normal", c.format === "text" ? "text-left" : "text-right")}>{c.label}</th>)}</tr></thead>
                    <tbody className="divide-y divide-line">
                      {b.rows.map((r, k) => <tr key={k}>{b.columns.map((c) => <td key={c.key} className={cn("px-4 py-2", c.format === "text" ? "text-left text-muted" : "text-right tnum")}>{r[c.key] === null || r[c.key] === undefined ? "—" : typeof r[c.key] === "number" ? format(r[c.key] as number, c.format) : String(r[c.key])}</td>)}</tr>)}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          case "payments":
            return (
              <div key={i} className="overflow-hidden rounded-md border border-line bg-surface">
                <div className="border-b border-line px-4 py-2.5 text-[13px] font-medium">{b.title}</div>
                <ul className="divide-y divide-line">
                  {b.rows.map((p) => (
                    <li key={p.id}>
                      <Link href={`/dashboard/payments/${p.id}`} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-2.5 text-[13px] hover:bg-white/3">
                        <span className="min-w-0"><Mono>{p.id}</Mono><span className="block truncate text-xs text-faint">{p.customer} · {p.method} · {ago(p.at)}{p.note ? ` · ${p.note}` : ""}</span></span>
                        <span className="text-right"><span className="block tnum">{inr(p.amount)}</span><Status value={p.status} /></span>
                        {p.score !== undefined ? <RiskPill score={p.score} /> : <span />}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          case "evidence":
            return (
              <div key={i} className="flex gap-3 rounded-md border border-accent/20 bg-accent-soft/40 px-4 py-3 text-[12.5px]">
                <Badge tone="accent" className="shrink-0">Model</Badge>
                <div><div className="font-medium text-fg">{b.model}</div><div className="mt-0.5 text-muted">{b.detail}</div></div>
              </div>
            );
        }
      })}
    </div>
  );
}
