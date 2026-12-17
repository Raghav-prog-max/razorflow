"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { useMe } from "@/components/app/session";
import { InsightCard, Kpi, LiveFeed, RangePicker, rangeLabel } from "@/components/app/widgets";
import { Donut, StateTiles } from "@/components/charts/small";
import { Legend, TimeChart, type Fmt } from "@/components/charts/time-chart";
import { Panel, Segmented } from "@/components/ui/primitives";
import { ChartSkeleton, ErrorState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { bucketLabel, date, inrShort, METHOD, ms, pct, signedPct, signedPp } from "@/lib/format";
import type { Insight, Kpis, Overview, Point, Range } from "@/lib/types";

type Metric = "volume" | "success" | "failed" | "net" | "avg" | "latency";

const METRICS: { key: Metric; label: string; fmt: Fmt; kpi: (k: Kpis) => number; point: (p: Point) => number; higherIsBetter: boolean; delta: "pct" | "pp" }[] = [
  { key: "volume", label: "Total volume", fmt: "inr", kpi: (k) => k.volume, point: (p) => p.volume, higherIsBetter: true, delta: "pct" },
  { key: "success", label: "Success rate", fmt: "pct", kpi: (k) => k.success_rate, point: (p) => (p.captured + p.failed ? p.captured / (p.captured + p.failed) : 0), higherIsBetter: true, delta: "pp" },
  { key: "failed", label: "Failed payments", fmt: "pct", kpi: (k) => k.failure_rate, point: (p) => (p.captured + p.failed ? p.failed / (p.captured + p.failed) : 0), higherIsBetter: false, delta: "pp" },
  { key: "net", label: "Net settlements", fmt: "inr", kpi: (k) => k.net_settlements, point: (p) => p.volume, higherIsBetter: true, delta: "pct" },
  { key: "avg", label: "Average payment", fmt: "inr", kpi: (k) => k.average_transaction, point: (p) => (p.captured ? p.volume / p.captured : 0), higherIsBetter: true, delta: "pct" },
  { key: "latency", label: "Median latency", fmt: "ms", kpi: (k) => k.latency_p50, point: () => 0, higherIsBetter: false, delta: "pct" },
];

export default function OverviewPage() {
  const me = useMe();
  const [range, setRange] = useState<Range>("30d");
  const [metric, setMetric] = useState<Metric>("volume");
  const [view, setView] = useState<"volume" | "outcomes">("volume");
  const { data, error, loading, reload, refreshing } = useApi<Overview>(`/analytics/overview?range=${range}`, { refreshMs: 30_000 });
  const insights = useApi<Insight[]>("/intelligence/insights");

  const m = METRICS.find((x) => x.key === metric)!;
  const chart = useMemo(() => {
    if (!data) return null;
    const x = data.series.map((p) => bucketLabel(p.t, data.bucket));
    const cur = data.series.map(m.point);
    const prev = data.previous_series.slice(-cur.length).map(m.point);
    return { x, cur, prev };
  }, [data, m]);

  const first = me.user.name.split(" ")[0];
  const hour = Number(new Date().toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHeader
        title={`${greet}, ${first}`}
        description={data ? `${inrShort(data.current.volume)} across ${data.current.payments.toLocaleString("en-IN")} payments, compared with the ${rangeLabel(range)}.` : "Loading your numbers…"}
        actions={<RangePicker value={range} onChange={setRange} />}
      />

      {error && !data ? <Panel><ErrorState error={error} retry={reload} /></Panel> : (
        <div className={refreshing ? "opacity-90 transition-opacity" : "transition-opacity"}>
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-3 xl:grid-cols-6">
            {METRICS.map((k) => {
              if (!data) return <div key={k.key} className="bg-surface px-4 py-3.5"><div className="skeleton h-3 w-20" /><div className="skeleton mt-2.5 h-6 w-24" /><div className="skeleton mt-2 h-3 w-14" /></div>;
              const c = k.kpi(data.current); const p = k.kpi(data.previous);
              const change = k.delta === "pp" ? c - p : p ? (c - p) / p : null;
              const good = change === null || Math.abs(change) < 0.0005 ? null : (change > 0) === k.higherIsBetter;
              const value = k.fmt === "inr" ? inrShort(c) : k.fmt === "pct" ? pct(c, k.key === "failed" ? 2 : 1) : ms(c);
              return (
                <Kpi
                  key={k.key} label={k.label} value={value}
                  delta={`${k.delta === "pp" ? signedPp(change) : signedPct(change)} vs prior`}
                  good={good}
                  spark={k.key === "latency" ? undefined : data.series.map(k.point)}
                  active={metric === k.key}
                  onSelect={k.key === "latency" ? undefined : () => { setMetric(k.key); setView("volume"); }}
                  hint={k.key === "net" ? "Captured volume minus fees, GST on fees and refunds" : undefined}
                />
              );
            })}
          </div>

          {/* main chart + feed */}
          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <Panel
              title={view === "volume" ? m.label : "Captured and failed payments"}
              description={view === "volume" ? `Dashed line is the ${rangeLabel(range)}` : "Count per period"}
              actions={<Segmented label="Chart" value={view} onChange={setView} options={[{ value: "volume", label: "Trend" }, { value: "outcomes", label: "Outcomes" }]} />}
            >
              {!data || !chart ? <ChartSkeleton height={260} /> : view === "volume" ? (
                <>
                  <TimeChart title={`${m.label} over time`} x={chart.x} fmt={m.fmt} kind="area" height={260}
                    series={[{ name: "This period", values: chart.cur }, { name: "Previous", values: chart.prev, ghost: true }]} />
                  <div className="mt-3"><Legend items={[{ name: "This period" }, { name: "Previous period", ghost: true }]} /></div>
                </>
              ) : (
                <>
                  <TimeChart title="Captured and failed payments" x={chart.x} kind="bar" height={260}
                    series={[{ name: "Captured", values: data.series.map((p) => p.captured), color: "#3dd68c" }, { name: "Failed", values: data.series.map((p) => p.failed), color: "#f2555a" }]} />
                  <div className="mt-3"><Legend items={[{ name: "Captured", color: "#3dd68c" }, { name: "Failed", color: "#f2555a" }]} /></div>
                </>
              )}
            </Panel>
            <LiveFeed action={<Link href="/dashboard/transactions" className="rounded-sm px-2 py-1 text-xs text-muted hover:bg-white/5 hover:text-fg">All</Link>} limit={9} />
          </div>

          {/* intelligence */}
          <section className="mt-4" aria-labelledby="flow-h">
            <div className="mb-2.5 flex items-baseline justify-between">
              <h2 id="flow-h" className="text-[13px] font-medium">What the models noticed</h2>
              <Link href="/dashboard/flow" className="text-xs text-muted hover:text-fg">Ask the models</Link>
            </div>
            <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 lg:mx-0 lg:grid lg:grid-cols-3 lg:px-0">
              {insights.data
                ? insights.data.slice(0, 6).map((i) => <div key={i.id} className="w-[82%] shrink-0 snap-start sm:w-[46%] lg:w-auto"><InsightCard insight={i} compact /></div>)
                : Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton h-28 w-[82%] shrink-0 sm:w-[46%] lg:w-auto" />)}
            </div>
          </section>

          {/* breakdowns */}
          <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
            <Panel title="Payment methods" description="Share of captured volume">
              {data ? (
                <>
                  <Donut label="Volume by payment method" center={inrShort(data.current.volume)} items={data.methods.map((x) => ({ label: METHOD[x.method]!, value: x.volume }))} />
                  <table className="mt-4 w-full text-[12.5px]">
                    <thead className="text-faint"><tr><th className="text-left font-normal">Method</th><th className="text-right font-normal">Success</th><th className="text-right font-normal">p50</th></tr></thead>
                    <tbody>{data.methods.map((x) => <tr key={x.method}><td className="py-1 text-muted">{METHOD[x.method]}</td><td className="text-right tnum">{pct(x.success_rate)}</td><td className="text-right tnum text-muted">{ms(x.latency_p50)}</td></tr>)}</tbody>
                  </table>
                </>
              ) : <ChartSkeleton height={180} />}
            </Panel>
            <Panel title="Settlements" description={data ? `${inrShort(data.pending_settlement.amount)} pending from ${data.pending_settlement.payments} payments` : undefined}
              actions={<Link href="/dashboard/transactions?type=SETTLEMENT" className="text-xs text-muted hover:text-fg">Ledger</Link>}>
              {data ? (
                <>
                  <TimeChart title="Settlements paid out" x={data.settlements.slice().reverse().map((s) => date(s.at).replace(/ \d{4}$/, ""))} kind="bar" fmt="inr" height={150}
                    series={[{ name: "Settled", values: data.settlements.slice().reverse().map((s) => s.amount), color: "#3dd68c" }]} />
                  <ul className="mt-3 divide-y divide-line text-[12.5px]">
                    {data.settlements.slice(0, 3).map((s) => (
                      <li key={s.id} className="flex justify-between py-1.5"><span className="text-muted">{date(s.at)} <span className="font-mono text-[11px] text-faint">{s.id}</span></span><span className="tnum">{inrShort(s.amount)}</span></li>
                    ))}
                  </ul>
                </>
              ) : <ChartSkeleton height={180} />}
            </Panel>
            <Panel title="Where customers pay from" description="Captured volume by state" className="lg:col-span-2 xl:col-span-1">
              {data ? <StateTiles data={data.geography} /> : <ChartSkeleton height={180} />}
            </Panel>
          </div>
        </div>
      )}
      {loading && !data && <span className="sr-only" role="status">Loading overview</span>}
    </>
  );
}
