"use client";

import { useMemo, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { RangePicker, rangeLabel } from "@/components/app/widgets";
import { BarList, CohortGrid, StateTiles } from "@/components/charts/small";
import { TimeChart } from "@/components/charts/time-chart";
import { Panel, Segmented } from "@/components/ui/primitives";
import { ChartSkeleton, ErrorState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { cn } from "@/lib/cn";
import { bucketLabel, inr, inrShort, int, METHOD, ms, pct, signedPct, signedPp } from "@/lib/format";
import type { Deep, Kpis, Method, Overview, Range } from "@/lib/types";

type Row = { label: string; get: (k: Kpis) => number; show: (v: number) => string; diff: "pct" | "pp"; up: boolean };
const ROWS: Row[] = [
  { label: "Payment volume", get: (k) => k.volume, show: inr, diff: "pct", up: true },
  { label: "Payments", get: (k) => k.payments, show: int, diff: "pct", up: true },
  { label: "Paying customers", get: (k) => k.customers, show: int, diff: "pct", up: true },
  { label: "Average payment", get: (k) => k.average_transaction, show: inr, diff: "pct", up: true },
  { label: "Success rate", get: (k) => k.success_rate, show: (v) => pct(v, 2), diff: "pp", up: true },
  { label: "Checkout conversion", get: (k) => k.conversion_rate, show: (v) => pct(v, 2), diff: "pp", up: true },
  { label: "Refund rate", get: (k) => k.refund_rate, show: (v) => pct(v, 2), diff: "pp", up: false },
  { label: "Chargeback rate", get: (k) => k.chargeback_rate, show: (v) => pct(v, 2), diff: "pp", up: false },
  { label: "Fees", get: (k) => k.fees, show: inr, diff: "pct", up: false },
  { label: "Net settlements", get: (k) => k.net_settlements, show: inr, diff: "pct", up: true },
  { label: "Latency, median", get: (k) => k.latency_p50, show: ms, diff: "pct", up: false },
  { label: "Latency, p95", get: (k) => k.latency_p95, show: ms, diff: "pct", up: false },
];

const METHODS: Method[] = ["UPI", "CARD", "NETBANKING", "WALLET"];

/** Success rate by hour of day (IST) for each method: shade is the rate, blank is too few payments to say. */
function HourGrid({ hourly }: { hourly: Deep["hourly"] }) {
  const at = useMemo(() => new Map(hourly.map((h) => [`${h.method}:${h.hour}`, h])), [hourly]);
  const tone = (r: number) => (r >= 0.985 ? "bg-ok/70" : r >= 0.97 ? "bg-ok/35" : r >= 0.95 ? "bg-warn/50" : "bg-bad/60");
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] table-fixed border-separate border-spacing-0.5 text-[11px]">
        <thead><tr><th className="w-24" />{Array.from({ length: 24 }, (_, h) => <th key={h} className="font-normal text-faint tnum">{h % 3 === 0 ? h : ""}</th>)}</tr></thead>
        <tbody>
          {METHODS.map((m) => (
            <tr key={m}>
              <th scope="row" className="pr-2 text-left font-normal text-muted">{METHOD[m]}</th>
              {Array.from({ length: 24 }, (_, h) => {
                const c = at.get(`${m}:${h}`);
                const ok = c && c.payments >= 10;
                return <td key={h} title={c ? `${METHOD[m]}, ${h}:00–${h}:59 IST: ${pct(c.success_rate, 1)} of ${c.payments}` : `${METHOD[m]}, ${h}:00: no payments`}
                  className={cn("h-6 rounded-[3px]", ok ? tone(c.success_rate) : "bg-white/3")} />;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-faint">
        {[["bg-ok/70", "98.5%+"], ["bg-ok/35", "97–98.5%"], ["bg-warn/50", "95–97%"], ["bg-bad/60", "under 95%"], ["bg-white/3", "fewer than 10 payments"]].map(([c, l]) => <span key={l} className="flex items-center gap-1.5"><span className={cn("size-2.5 rounded-[2px]", c)} />{l}</span>)}
      </div>
    </div>
  );
}

export default function AnalyticsPage() {
  const [range, setRange] = useState<Range>("30d");
  const [measure, setMeasure] = useState<"volume" | "captured" | "failed">("volume");
  const deep = useApi<Deep>(`/analytics/deep?range=${range}`);
  const overview = useApi<Overview>(`/analytics/overview?range=${range}`);
  const d = deep.data;

  const chart = useMemo(() => {
    if (!d) return null;
    const n = Math.max(d.series.length, d.previous_series.length);
    const pad = (s: Deep["series"]) => Array.from({ length: n }, (_, i) => s[s.length - n + i]?.[measure] ?? 0);
    return { x: d.series.map((p) => bucketLabel(p.t, d.bucket)), cur: pad(d.series), prev: pad(d.previous_series) };
  }, [d, measure]);

  const reasons = useMemo(() => {
    if (!d) return [];
    const total = d.failure_reasons.reduce((a, r) => a + r.count, 0) || 1;
    return d.failure_reasons.slice(0, 8).map((r) => ({ label: r.reason, value: r.count, sub: `${METHOD[r.method]} · ${pct(r.count / total, 0)}` }));
  }, [d]);

  return (
    <>
      <PageHeader title="Analytics" description={`This period compared with the ${rangeLabel(range)}: where money comes from, where payments fail, and whether customers come back.`}
        actions={<RangePicker value={range} onChange={setRange} />} />
      {deep.error ? <Panel><ErrorState error={deep.error} retry={deep.reload} /></Panel> : (
        <div className="grid gap-4">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_460px]">
            <Panel title="Against the previous period" description="Dashed line is the previous period, aligned bucket by bucket"
              actions={<Segmented label="Measure" value={measure} onChange={setMeasure} options={[{ value: "volume", label: "Volume" }, { value: "captured", label: "Captured" }, { value: "failed", label: "Failed" }]} />}>
              {chart ? <TimeChart title="This period against the previous" x={chart.x} kind="area" fmt={measure === "volume" ? "inr" : "int"} height={250}
                series={[{ name: "This period", values: chart.cur }, { name: "Previous", values: chart.prev, ghost: true }]} /> : <ChartSkeleton height={250} />}
            </Panel>
            <Panel title="Period comparison" bodyClassName="p-0">
              {d ? (
                <table className="w-full text-[13px] tnum">
                  <thead className="text-xs text-faint"><tr className="border-b border-line"><th className="px-4 py-2 text-left font-normal">Measure</th><th className="px-2 py-2 text-right font-normal">Now</th><th className="px-2 py-2 text-right font-normal">Before</th><th className="px-4 py-2 text-right font-normal">Change</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {ROWS.map((r) => {
                      const c = r.get(d.current), p = r.get(d.previous);
                      const ch = r.diff === "pp" ? c - p : p ? (c - p) / p : null;
                      const good = ch === null || Math.abs(ch) < 0.0005 ? null : (ch > 0) === r.up;
                      return (
                        <tr key={r.label}>
                          <td className="whitespace-nowrap px-4 py-1.5 text-muted">{r.label}</td>
                          <td className="px-2 py-1.5 text-right">{r.show(c)}</td>
                          <td className="px-2 py-1.5 text-right text-faint">{r.show(p)}</td>
                          <td className={cn("px-4 py-1.5 text-right text-xs", good === null ? "text-faint" : good ? "text-ok" : "text-bad")}>{r.diff === "pp" ? signedPp(ch) : signedPct(ch)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : <div className="p-4"><div className="skeleton h-80" /></div>}
            </Panel>
          </div>

          <Panel title="Payment methods" description="Share of volume, success and speed, with the change from the previous period" bodyClassName="p-0">
            {d ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-[13px] tnum">
                  <thead className="text-xs text-faint"><tr className="border-b border-line"><th className="px-4 py-2 text-left font-normal">Method</th><th className="px-4 py-2 text-left font-normal">Share of volume</th><th className="px-4 py-2 text-right font-normal">Volume</th><th className="px-4 py-2 text-right font-normal">Payments</th><th className="px-4 py-2 text-right font-normal">Success</th><th className="px-4 py-2 text-right font-normal">Median latency</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {d.methods.map((m) => {
                      const share = m.volume / (d.current.volume || 1);
                      const sd = m.previous ? m.success_rate - m.previous.success_rate : null;
                      return (
                        <tr key={m.method}>
                          <td className="px-4 py-2.5">{METHOD[m.method]}</td>
                          <td className="px-4 py-2.5"><div className="flex items-center gap-2"><span className="h-1.5 w-32 rounded-full bg-white/5"><span className="block h-full rounded-full bg-accent" style={{ width: `${share * 100}%` }} /></span><span className="text-xs text-muted">{pct(share, 0)}</span></div></td>
                          <td className="px-4 py-2.5 text-right">{inrShort(m.volume)}<div className="text-[11px] text-faint">{m.previous ? signedPct(m.previous.volume ? (m.volume - m.previous.volume) / m.previous.volume : null) : "new"}</div></td>
                          <td className="px-4 py-2.5 text-right">{int(m.payments)}</td>
                          <td className="px-4 py-2.5 text-right">{pct(m.success_rate, 2)}<div className={cn("text-[11px]", sd === null || Math.abs(sd) < 0.0005 ? "text-faint" : sd > 0 ? "text-ok" : "text-bad")}>{signedPp(sd)}</div></td>
                          <td className="px-4 py-2.5 text-right">{ms(m.latency_p50)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <div className="p-4"><div className="skeleton h-40" /></div>}
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Why payments failed" description={d ? `${int(d.failure_reasons.reduce((a, r) => a + r.count, 0))} failures this period, by reason` : undefined}>
              {d ? (reasons.length ? <BarList items={reasons} color="#f2555a" /> : <p className="text-[13px] text-muted">No failed payments this period.</p>) : <ChartSkeleton height={220} />}
            </Panel>
            <Panel title="Payment sizes" description="How many payments fall in each band, and the volume they carry">
              {d ? <BarList fmt="int" items={d.distribution.map((b) => ({ label: b.bucket, value: b.payments, sub: inrShort(b.volume) }))} /> : <ChartSkeleton height={220} />}
            </Panel>
          </div>

          <Panel title="Success by hour of day" description="Hover a cell for the rate and count. Times are IST.">
            {d ? <HourGrid hourly={d.hourly} /> : <ChartSkeleton height={140} />}
          </Panel>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Panel title="Customer retention" description="Share of each month's new customers who paid again in later months">
              {d ? <CohortGrid cohorts={d.cohorts} /> : <ChartSkeleton height={220} />}
            </Panel>
            <Panel title="Where payments come from" description="Volume by billing state">
              {overview.data ? <StateTiles data={overview.data.geography} /> : <ChartSkeleton height={220} />}
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}
