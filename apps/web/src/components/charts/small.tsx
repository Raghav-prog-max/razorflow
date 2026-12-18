"use client";

import { motion } from "framer-motion";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { format, inrShort, int } from "@/lib/format";
import type { Fmt } from "./time-chart";

/** Horizontal bars for ranked categories; values are labelled, so no axis is needed. */
export function BarList({ items, fmt = "int", color = "#8b93ff" }: { items: { label: string; value: number; sub?: string }[]; fmt?: Fmt; color?: string }) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="grid gap-2.5">
      {items.map((it, i) => (
        <li key={it.label} className="grid gap-1">
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="truncate text-muted">{it.label}</span>
            <span className="shrink-0 tnum text-fg">{format(it.value, fmt)}{it.sub && <span className="ml-1.5 text-xs text-faint">{it.sub}</span>}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
            <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${(it.value / max) * 100}%` }} transition={{ duration: 0.5, delay: i * 0.04, ease: [0.25, 1, 0.5, 1] }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const DONUT = ["#8b93ff", "#5cb8ff", "#3dd68c", "#f5b544", "#9aa1ad"];

export function Donut({ items, center, label }: { items: { label: string; value: number }[]; center: string; label: string }) {
  const [active, setActive] = useState<number | null>(null);
  const total = items.reduce((a, b) => a + b.value, 0) || 1;
  const r = 52;
  const c = 2 * Math.PI * r;
  const lens = items.map((it) => (it.value / total) * c);
  const offsets = lens.map((_, i) => lens.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <div className="flex items-center gap-6">
      <svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label={label} className="shrink-0 -rotate-90">
        <circle cx="66" cy="66" r={r} fill="none" stroke="rgb(255 255 255 / 0.05)" strokeWidth="14" />
        {items.map((it, i) => {
          const len = lens[i]!;
          return (
            <motion.circle
              key={it.label}
              cx="66" cy="66" r={r} fill="none" stroke={DONUT[i % DONUT.length]} strokeWidth={active === i ? 17 : 14}
              strokeDasharray={`${Math.max(len - 2, 0)} ${c}`} strokeDashoffset={-offsets[i]!}
              initial={{ opacity: 0 }} animate={{ opacity: active === null || active === i ? 1 : 0.35 }}
              onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)}
            />
          );
        })}
        <g className="rotate-90 origin-center">
          <text x="66" y="63" textAnchor="middle" className="fill-fg text-[15px] font-semibold tnum">{active === null ? center : `${((items[active]!.value / total) * 100).toFixed(1)}%`}</text>
          <text x="66" y="80" textAnchor="middle" className="fill-faint text-[10px]">{active === null ? "of volume" : items[active]!.label}</text>
        </g>
      </svg>
      <ul className="grid flex-1 gap-2 text-[13px]">
        {items.map((it, i) => (
          <li key={it.label} onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)} className={cn("flex items-center justify-between gap-2 transition-opacity", active !== null && active !== i && "opacity-50")}>
            <span className="flex items-center gap-2 text-muted"><span className="size-2 rounded-[3px]" style={{ background: DONUT[i % DONUT.length] }} />{it.label}</span>
            <span className="tnum">{inrShort(it.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Sparkline({ values, color = "#8b93ff", height = 28, width = 96 }: { values: number[]; color?: string; height?: number; width?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * width).toFixed(1)},${(height - ((v - min) / (max - min || 1)) * (height - 2) - 1).toFixed(1)}`).join("");
  return <svg width={width} height={height} aria-hidden className="overflow-visible"><path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" /></svg>;
}

/** Cohort retention triangle: rows are acquisition months, columns months since. */
export function CohortGrid({ cohorts }: { cohorts: { cohort: string; size: number; retention: number[] }[] }) {
  const cols = Math.max(...cohorts.map((c) => c.retention.length), 1);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-1 text-xs">
        <thead>
          <tr className="text-faint">
            <th className="text-left font-normal">Cohort</th><th className="text-right font-normal">Customers</th>
            {Array.from({ length: cols }, (_, i) => <th key={i} className="font-normal">M{i}</th>)}
          </tr>
        </thead>
        <tbody>
          {cohorts.map((c) => (
            <tr key={c.cohort}>
              <td className="pr-2 text-muted tnum">{c.cohort}</td>
              <td className="pr-2 text-right tnum">{int(c.size)}</td>
              {Array.from({ length: cols }, (_, i) => {
                const v = c.retention[i];
                return (
                  <td key={i} className="h-7 min-w-11 rounded-[4px] text-center tnum" style={{ background: v === undefined ? "transparent" : `rgb(139 147 255 / ${0.06 + v * 0.75})`, color: v !== undefined && v > 0.5 ? "#07080a" : undefined }}>
                    {v === undefined ? "" : `${Math.round(v * 100)}%`}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A tile cartogram of Indian states: equal tiles, roughly geographic placement. */
const TILES: [string, string, number, number][] = [
  ["JK", "Jammu & Kashmir", 2, 0], ["HP", "Himachal Pradesh", 2, 1], ["PB", "Punjab", 1, 1], ["CH", "Chandigarh", 1, 2], ["UK", "Uttarakhand", 3, 1],
  ["HR", "Haryana", 2, 2], ["DL", "Delhi", 3, 2], ["RJ", "Rajasthan", 1, 3], ["UP", "Uttar Pradesh", 3, 3], ["BR", "Bihar", 5, 3],
  ["GJ", "Gujarat", 0, 4], ["MP", "Madhya Pradesh", 2, 4], ["JH", "Jharkhand", 4, 4], ["WB", "West Bengal", 5, 4], ["AS", "Assam", 6, 3],
  ["MH", "Maharashtra", 1, 5], ["CT", "Chhattisgarh", 3, 5], ["OR", "Odisha", 4, 5], ["GA", "Goa", 1, 6], ["TG", "Telangana", 2, 6],
  ["KA", "Karnataka", 1, 7], ["AP", "Andhra Pradesh", 2, 7], ["KL", "Kerala", 1, 8], ["TN", "Tamil Nadu", 2, 8],
];

export function StateTiles({ data }: { data: { state: string; volume: number; payments: number }[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const by = new Map(data.map((d) => [d.state, d]));
  const max = Math.max(...data.map((d) => d.volume), 1);
  const s = 34;
  const h = hover ? by.get(hover) : undefined;
  return (
    <div className="flex flex-wrap items-start gap-6">
      <svg width={7 * s + 8} height={9 * s + 8} role="img" aria-label="Payment volume by state" className="shrink-0">
        {TILES.map(([code, name, x, y]) => {
          const d = by.get(name);
          const t = d ? Math.sqrt(d.volume / max) : 0;
          return (
            <g key={code} transform={`translate(${x * s + 4},${y * s + 4})`} onPointerEnter={() => setHover(name)} onPointerLeave={() => setHover(null)}>
              <rect width={s - 3} height={s - 3} rx={5} fill={d ? `rgb(139 147 255 / ${0.08 + t * 0.85})` : "rgb(255 255 255 / 0.03)"} stroke={hover === name ? "#eceef2" : "rgb(255 255 255 / 0.06)"} />
              <text x={(s - 3) / 2} y={(s - 3) / 2 + 3.5} textAnchor="middle" className={cn("text-[9.5px] font-medium", t > 0.55 ? "fill-bg" : "fill-muted")}>{code}</text>
            </g>
          );
        })}
      </svg>
      <div className="min-w-40 flex-1 text-[13px]">
        {h ? (
          <div className="grid gap-1">
            <div className="font-medium">{hover}</div>
            <div className="text-muted">{inrShort(h.volume)} · {int(h.payments)} payments</div>
          </div>
        ) : (
          <ul className="grid gap-1.5">
            {data.slice(0, 6).map((d) => (
              <li key={d.state} className="flex justify-between gap-3"><span className="text-muted">{d.state}</span><span className="tnum">{inrShort(d.volume)}</span></li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
