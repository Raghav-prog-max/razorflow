"use client";

import { motion } from "framer-motion";
import { memo, useId, useMemo, useRef, useState } from "react";
import { format } from "@/lib/format";
import { useWidth } from "./use-width";

export type Fmt = "inr" | "pct" | "int" | "ms" | "text";
export interface Series {
  name: string;
  values: number[];
  /** Dashed, quieter: for comparison periods. */
  ghost?: boolean;
  color?: string;
}

const PALETTE = ["#8b93ff", "#5cb8ff", "#3dd68c", "#f5b544", "#f2555a"];

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/**
 * Line, area or grouped bar chart with a keyboard- and pointer-driven crosshair.
 * The values are also exposed as an sr-only table, so the chart is not image-only.
 */
export const TimeChart = memo(function TimeChart({ x, series, kind = "line", fmt = "int", height = 220, band, title, highlightLast }: {
  x: string[];
  series: Series[];
  kind?: "line" | "area" | "bar";
  fmt?: Fmt;
  height?: number;
  band?: { lo: number[]; hi: number[] };
  title: string;
  highlightLast?: boolean;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  // With a forecast band, 0 marks "no value here" (actuals end where the forecast starts).
  const cell = (v: number | undefined) => (band && !v ? "—" : format(v ?? 0, fmt));
  const gid = useId().replace(/:/g, "");
  const pad = { l: 46, r: 10, t: 10, b: 22 };
  const w = Math.max(width, 200);
  const iw = w - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const max = useMemo(() => niceMax(Math.max(...series.flatMap((s) => s.values), ...(band?.hi ?? []), 0)), [series, band]);
  const n = x.length;
  const xAt = (i: number) => pad.l + (kind === "bar" ? (iw / n) * (i + 0.5) : n > 1 ? (iw / (n - 1)) * i : iw / 2);
  const yAt = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))));
  const svgRef = useRef<SVGSVGElement>(null);

  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join("");
  const onMove = (clientX: number) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || !n) return;
    const rel = clientX - box.left - pad.l;
    const i = kind === "bar" ? Math.floor(rel / (iw / n)) : Math.round(rel / (iw / Math.max(n - 1, 1)));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };

  return (
    <div ref={ref} className="relative w-full select-none">
      <svg
        ref={svgRef}
        width={w}
        height={height}
        role="img"
        aria-label={title}
        tabIndex={0}
        onPointerMove={(e) => onMove(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
          if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? n) - 1));
        }}
        onBlur={() => setHover(null)}
        className="block overflow-visible outline-none focus-visible:ring-1 focus-visible:ring-accent/40 rounded-sm"
      >
        <defs>
          <linearGradient id={`a${gid}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={series[0]?.color ?? PALETTE[0]} stopOpacity="0.28" />
            <stop offset="1" stopColor={series[0]?.color ?? PALETTE[0]} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={yAt(t)} y2={yAt(t)} stroke="rgb(255 255 255 / 0.05)" />
            <text x={pad.l - 8} y={yAt(t) + 3.5} textAnchor="end" className="fill-faint text-[10px] tnum">{format(t, fmt)}</text>
          </g>
        ))}
        {x.map((label, i) => i % labelEvery === 0 && (
          <text key={i} x={xAt(i)} y={height - 6} textAnchor="middle" className="fill-faint text-[10px] tnum">{label}</text>
        ))}
        {band && (
          <path
            d={`${path(band.hi).replace(/M/, "M")} ${band.lo.map((_, j) => { const i = band.lo.length - 1 - j; return `L${xAt(i).toFixed(1)},${yAt(band.lo[i]!).toFixed(1)}`; }).join("")} Z`}
            fill="rgb(139 147 255 / 0.12)"
            style={{ clipPath: "inset(0)" }}
          />
        )}
        {kind === "bar"
          ? series.map((s, si) => {
              const bw = Math.max(2, (iw / n) * 0.72 / series.length);
              return s.values.map((v, i) => (
                <motion.rect
                  key={`${si}-${i}`}
                  x={xAt(i) - (bw * series.length) / 2 + si * bw}
                  width={bw - 1}
                  rx={2}
                  initial={{ y: yAt(0), height: 0 }}
                  animate={{ y: yAt(v), height: Math.max(0, yAt(0) - yAt(v)) }}
                  transition={{ duration: 0.45, delay: Math.min(i * 0.012, 0.3), ease: [0.25, 1, 0.5, 1] }}
                  fill={s.color ?? (s.ghost ? "rgb(255 255 255 / 0.13)" : PALETTE[si])}
                  opacity={hover === null || hover === i ? 1 : 0.45}
                  className={highlightLast && i === n - 1 ? "" : undefined}
                />
              ));
            })
          : series.map((s, si) => {
              const visible = s.values.map((v, i) => ({ v, i })).filter(({ v }) => v > 0 || !band);
              const d = path(s.values);
              return (
                <g key={s.name}>
                  {kind === "area" && si === 0 && !band && <path d={`${d} L${xAt(n - 1)},${yAt(0)} L${xAt(0)},${yAt(0)} Z`} fill={`url(#a${gid})`} />}
                  <motion.path
                    d={band && visible.length ? visible.map(({ v, i }, k) => `${k ? "L" : "M"}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join("") : d}
                    fill="none"
                    stroke={s.color ?? (s.ghost ? "rgb(255 255 255 / 0.3)" : PALETTE[si])}
                    strokeWidth={s.ghost ? 1.25 : 1.75}
                    strokeDasharray={s.ghost ? "4 4" : undefined}
                    strokeLinejoin="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.7, ease: [0.25, 1, 0.5, 1] }}
                  />
                </g>
              );
            })}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={xAt(hover)} x2={xAt(hover)} y1={pad.t} y2={pad.t + ih} stroke="rgb(255 255 255 / 0.18)" />
            {kind !== "bar" && series.map((s, si) => (s.values[hover] ?? 0) > 0 || !band ? (
              <circle key={s.name} cx={xAt(hover)} cy={yAt(s.values[hover] ?? 0)} r={3.5} fill="#07080a" stroke={s.color ?? (s.ghost ? "#9aa1ad" : PALETTE[si])} strokeWidth={1.75} />
            ) : null)}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-sm border border-line-strong bg-overlay/95 px-2.5 py-2 text-xs shadow-pop backdrop-blur"
          style={{ left: Math.min(Math.max(xAt(hover) + 12, 0), w - 160) }}
        >
          <div className="mb-1 text-faint tnum">{x[hover]}</div>
          {series.map((s, si) => (
            <div key={s.name} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted">
                <span className="size-1.5 rounded-full" style={{ background: s.color ?? (s.ghost ? "#9aa1ad" : PALETTE[si]) }} />{s.name}
              </span>
              <span className="tnum text-fg">{cell(s.values[hover])}</span>
            </div>
          ))}
          {band && (band.hi[hover] ?? 0) > 0 && <div className="mt-1 text-faint tnum">80%: {format(band.lo[hover]!, fmt)} – {format(band.hi[hover]!, fmt)}</div>}
        </div>
      )}
      <table className="sr-only">
        <caption>{title}</caption>
        <thead><tr><th>Period</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
        <tbody>{x.map((l, i) => <tr key={i}><td>{l}</td>{series.map((s) => <td key={s.name}>{cell(s.values[i])}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
});

export function Legend({ items }: { items: { name: string; color?: string; ghost?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      {items.map((s, i) => (
        <span key={s.name} className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded" style={{ background: s.color ?? (s.ghost ? "#9aa1ad" : PALETTE[i]), opacity: s.ghost ? 0.7 : 1 }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}
