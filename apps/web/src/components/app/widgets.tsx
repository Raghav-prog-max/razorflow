"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Sparkline } from "@/components/charts/small";
import { Badge, Segmented } from "@/components/ui/primitives";
import { useNow } from "@/hooks/misc";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, inr, METHOD } from "@/lib/format";
import type { Insight, PaymentRow, Range } from "@/lib/types";
import { useEnvironment } from "@/stores/environment";

export const RANGES: { value: Range; label: string }[] = [
  { value: "24h", label: "24H" }, { value: "7d", label: "7D" }, { value: "30d", label: "30D" }, { value: "90d", label: "90D" }, { value: "1y", label: "1Y" },
];

export function RangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return <Segmented label="Time range" value={value} onChange={onChange} options={RANGES} />;
}

export function rangeLabel(r: Range) {
  return { "24h": "previous 24 hours", "7d": "previous 7 days", "30d": "previous 30 days", "90d": "previous 90 days", "1y": "previous year" }[r];
}

/** A KPI that is also a control: selecting it charts that metric below. */
export function Kpi({ label, value, delta, good, spark, active, onSelect, hint }: {
  label: string; value: string; delta: string; good: boolean | null; spark?: number[]; active?: boolean; onSelect?: () => void; hint?: string;
}) {
  const Comp = onSelect ? "button" : "div";
  return (
    <Comp
      {...(onSelect ? { onClick: onSelect, "aria-pressed": active } : {})}
      title={hint}
      className={cn(
        "group relative flex min-w-0 flex-col items-start gap-1 bg-surface px-4 py-3.5 text-left transition-colors duration-150",
        onSelect && "hover:bg-raised",
        active && "bg-raised",
      )}
    >
      {active && <motion.span layoutId="kpi-active" className="absolute inset-x-0 top-0 h-0.5 bg-accent" transition={{ duration: 0.2 }} />}
      <span className="text-xs text-muted">{label}</span>
      <span className="text-[22px] font-semibold leading-tight tracking-[-0.02em] tnum">{value}</span>
      <span className="flex w-full items-center justify-between gap-2">
        <span title="Change versus the previous period" className={cn("text-xs whitespace-nowrap tnum", good === null ? "text-faint" : good ? "text-ok" : "text-bad")}>{delta}</span>
        {spark && <Sparkline values={spark} width={64} height={20} color={active ? "#8b93ff" : "rgb(255 255 255 / 0.3)"} />}
      </span>
    </Comp>
  );
}

const SEV: Record<Insight["severity"], { tone: "info" | "ok" | "warn" | "bad"; label: string }> = {
  INFO: { tone: "info", label: "Info" }, SUCCESS: { tone: "ok", label: "Good news" }, WARNING: { tone: "warn", label: "Warning" }, CRITICAL: { tone: "bad", label: "Critical" },
};

export function InsightCard({ insight, compact }: { insight: Insight; compact?: boolean }) {
  const s = SEV[insight.severity];
  return (
    <Link href={insight.href ?? `/dashboard/flow${insight.intent ? `?ask=${insight.intent}` : ""}`} className={cn("group flex min-w-0 flex-col rounded-md border border-line bg-surface p-4 transition-colors hover:border-line-strong", compact ? "gap-1.5" : "gap-2")}>
      <div className="flex items-center justify-between gap-2">
        <Badge tone={s.tone} dot>{s.label}</Badge>
        <span className="truncate text-[11px] text-faint">{insight.source}</span>
      </div>
      <div className="text-[13.5px] font-medium leading-snug">{insight.title}</div>
      <p className={cn("text-[12.5px] leading-relaxed text-muted", compact && "line-clamp-2")}>{insight.detail}</p>
    </Link>
  );
}

/**
 * Polls for payments newer than the newest one shown. New rows slide in at the
 * top; the list keeps the latest 40. Pauses while the tab is hidden.
 */
export function useLiveFeed(intervalMs = 4000, filter?: (p: PaymentRow) => boolean) {
  const environment = useEnvironment((s) => s.environment);
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [paused, setPaused] = useState(false);
  const newest = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    newest.current = null;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      const since = newest.current ? `&since=${encodeURIComponent(newest.current)}` : "";
      try {
        const res = await api<PaymentRow[]>(`/analytics/feed?limit=${newest.current ? 20 : 25}${since}`, { environment });
        if (cancelled || res.data.length === 0) return;
        newest.current = res.data[0]!.createdAt;
        setRows((r) => (since ? [...res.data, ...r] : res.data).slice(0, 40));
        if (since) setFresh(new Set(res.data.map((p) => p.id)));
      } catch { /* the shell's status light reports outages */ }
    };
    void tick();
    const t = setInterval(() => { if (!paused) void tick(); }, intervalMs);
    return () => { cancelled = true; clearInterval(t); };
  }, [environment, intervalMs, paused]);

  return { rows: filter ? rows.filter(filter) : rows, fresh, paused, setPaused };
}

export function FeedRow({ p, fresh, now }: { p: PaymentRow; fresh: boolean; now: number }) {
  const failed = p.status === "FAILED";
  const risky = (p.risk?.score ?? 0) >= 60;
  return (
    <motion.li layout initial={fresh ? { opacity: 0, y: -10, backgroundColor: "rgba(139,147,255,0.10)" } : false} animate={{ opacity: 1, y: 0, backgroundColor: "rgba(0,0,0,0)" }} transition={{ duration: 0.45 }}>
      <Link href={`/dashboard/payments/${p.id}`} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-2.5 hover:bg-white/3">
        <span className={cn("size-1.5 rounded-full", failed ? "bg-bad" : risky ? "bg-warn" : p.status === "CAPTURED" ? "bg-ok" : "bg-info")} />
        <span className="min-w-0">
          <span className="block truncate text-[13px]">{p.customer?.name ?? "Guest"} <span className="text-faint">· {METHOD[p.methodType]}{p.bank ? ` ${p.bank}` : ""}</span></span>
          <span className="block truncate text-[11.5px] text-faint">{failed ? p.failureReason ?? "Failed" : p.city ?? ""}{risky ? ` · risk ${p.risk!.score}` : ""}</span>
        </span>
        <span className="text-right">
          <span className={cn("block text-[13px] tnum", failed && "text-faint line-through decoration-bad/60")}>{inr(p.amount)}</span>
          <span className="block text-[11px] text-faint tnum">{ago(p.createdAt, now)}</span>
        </span>
      </Link>
    </motion.li>
  );
}

export function LiveFeed({ title = "Live payments", limit = 12, action }: { title?: string; limit?: number; action?: ReactNode }) {
  const { rows, fresh, paused, setPaused } = useLiveFeed();
  const now = useNow(5000);
  return (
    <section className="flex min-w-0 flex-col rounded-md border border-line bg-surface">
      <header className="flex h-11 items-center justify-between border-b border-line px-4">
        <h2 className="flex items-center gap-2 text-[13px] font-medium">
          <span className={cn("relative size-1.5 rounded-full", paused ? "bg-faint" : "bg-ok")}>{!paused && <span className="absolute inset-0 animate-ping rounded-full bg-ok/70" />}</span>
          {title}
        </h2>
        <div className="flex items-center gap-1">
          {action}
          <button onClick={() => setPaused(!paused)} aria-pressed={paused} className="rounded-sm px-2 py-1 text-xs text-muted hover:bg-white/5 hover:text-fg">{paused ? "Resume" : "Pause"}</button>
        </div>
      </header>
      <ul className="divide-y divide-line overflow-hidden" aria-live="polite" aria-relevant="additions">
        <AnimatePresence initial={false}>
          {rows.slice(0, limit).map((p) => <FeedRow key={p.id} p={p} fresh={fresh.has(p.id)} now={now} />)}
        </AnimatePresence>
        {rows.length === 0 && Array.from({ length: 6 }, (_, i) => <li key={i} className="px-4 py-3"><div className="skeleton h-3.5 w-full" /></li>)}
      </ul>
    </section>
  );
}
