"use client";

import gsap from "gsap";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/hooks/misc";

/**
 * The hero: a running model of one payment's path. Each packet is a synthetic
 * payment that the risk stage may block and the gateway may decline; whatever
 * reaches settlement adds to the running total. Hover or focus a stage to see
 * the last payment it handled.
 */

const STAGES = [
  { id: "merchant", name: "Merchant", role: "Creates the order and opens checkout" },
  { id: "request", name: "Payment request", role: "Validates, assigns an idempotency key" },
  { id: "risk", name: "Risk model", role: "Scores chargeback probability in < 15 ms" },
  { id: "gateway", name: "Gateway", role: "Routes to the cheapest healthy rail" },
  { id: "network", name: "Bank / network", role: "NPCI, Visa, RuPay, Mastercard, banks" },
  { id: "settlement", name: "Settlement", role: "T+2 to your account, net of fees" },
] as const;
type StageId = (typeof STAGES)[number]["id"];

interface Packet {
  id: string;
  method: "UPI" | "Card" | "Netbanking" | "Wallet";
  amount: number;
  risk: number;
  outcome: "captured" | "blocked" | "declined";
  latency: Record<StageId, number>;
  at: number;
}

const METHODS: Packet["method"][] = ["UPI", "UPI", "UPI", "UPI", "Card", "Card", "Netbanking", "Wallet"];
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const rid = () => "pay_" + Array.from({ length: 14 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");

function makePacket(): Packet {
  const method = METHODS[Math.floor(Math.random() * METHODS.length)]!;
  const amount = Math.round(Math.exp(7.4 + Math.random() * 2.2 + (method === "Card" ? 0.5 : 0))) * 100;
  const r = Math.random();
  const risk = r < 0.04 ? 86 + Math.floor(Math.random() * 13) : r < 0.12 ? 35 + Math.floor(Math.random() * 30) : 2 + Math.floor(Math.random() * 24);
  const outcome: Packet["outcome"] = risk >= 85 ? "blocked" : Math.random() < (method === "Card" ? 0.06 : 0.025) ? "declined" : "captured";
  const j = () => Math.random();
  return {
    id: rid(), method, amount, risk, outcome, at: Date.now(),
    latency: { merchant: 4 + Math.round(j() * 6), request: 9 + Math.round(j() * 8), risk: 6 + Math.round(j() * 8), gateway: 14 + Math.round(j() * 20), network: method === "UPI" ? 120 + Math.round(j() * 260) : 220 + Math.round(j() * 420), settlement: 0 },
  };
}

const inr = (paise: number) => "₹" + Math.round(paise / 100).toLocaleString("en-IN");
const riskLabel = (s: number) => (s >= 85 ? "Blocked" : s >= 60 ? "Review" : s >= 30 ? "Medium" : "Low");

export function Pipeline() {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const [vertical, setVertical] = useState(false);
  const [last, setLast] = useState<Partial<Record<StageId, Packet>>>({});
  const [active, setActive] = useState<StageId | null>(null);
  const [totals, setTotals] = useState({ settled: 0, count: 0, blocked: 0, declined: 0 });
  const [running, setRunning] = useState(true);
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const m = window.matchMedia("(max-width: 767px)");
    const set = () => setVertical(m.matches);
    set();
    m.addEventListener("change", set);
    return () => m.removeEventListener("change", set);
  }, []);

  /** Centre of stage i within the packet layer, in px. */
  const point = useCallback((i: number) => {
    const el = root.current?.querySelector<HTMLElement>(`[data-stage="${i}"] [data-dot]`);
    const base = layer.current?.getBoundingClientRect();
    if (!el || !base) return { x: 0, y: 0 };
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2 - base.left, y: b.top + b.height / 2 - base.top };
  }, []);

  const launch = useCallback(() => {
    if (!layer.current) return;
    const p = makePacket();
    const dot = document.createElement("span");
    const color = p.outcome === "blocked" ? "#f2555a" : p.outcome === "declined" ? "#f5b544" : "#8b93ff";
    dot.className = "absolute left-0 top-0 size-2 rounded-full";
    dot.style.background = color;
    dot.style.boxShadow = `0 0 12px 2px ${color}`;
    layer.current.appendChild(dot);
    const stopAt = p.outcome === "blocked" ? 2 : p.outcome === "declined" ? 4 : 5;
    const start = point(0);
    gsap.set(dot, { x: start.x - 4, y: start.y - 4, opacity: 0, scale: 0.4 });
    const tl = gsap.timeline({ onComplete: () => dot.remove() });
    tl.to(dot, { opacity: 1, scale: 1, duration: 0.2 });
    for (let i = 1; i <= stopAt; i++) {
      const q = point(i);
      const stage = STAGES[i]!.id;
      tl.to(dot, { x: q.x - 4, y: q.y - 4, duration: i === 4 ? 0.9 : 0.6, ease: "power1.inOut" });
      tl.call(() => {
        setLast((s) => ({ ...s, [stage]: { ...p, at: Date.now() } }));
        root.current?.querySelector(`[data-stage="${i}"]`)?.animate([{ boxShadow: `0 0 0 1px ${color}` }, { boxShadow: "0 0 0 1px transparent" }], { duration: 600 });
      });
    }
    setLast((s) => ({ ...s, merchant: p }));
    tl.call(() => {
      setTotals((t) => ({
        settled: t.settled + (p.outcome === "captured" ? p.amount : 0),
        count: t.count + 1,
        blocked: t.blocked + (p.outcome === "blocked" ? 1 : 0),
        declined: t.declined + (p.outcome === "declined" ? 1 : 0),
      }));
    });
    tl.to(dot, { opacity: 0, scale: p.outcome === "captured" ? 2.2 : 0.2, duration: 0.3 });
  }, [point]);

  useEffect(() => {
    if (!running) return;
    if (reduced) {
      // No moving packets: advance the readouts on a slow cadence instead.
      const t = setInterval(() => {
        const p = makePacket();
        setLast(Object.fromEntries(STAGES.map((s) => [s.id, p])) as Record<StageId, Packet>);
        setTotals((x) => ({ settled: x.settled + (p.outcome === "captured" ? p.amount : 0), count: x.count + 1, blocked: x.blocked + (p.outcome === "blocked" ? 1 : 0), declined: x.declined + (p.outcome === "declined" ? 1 : 0) }));
      }, 2400);
      return () => clearInterval(t);
    }
    let timer: ReturnType<typeof setTimeout>;
    const loop = () => {
      if (document.visibilityState === "visible") launch();
      timer = setTimeout(loop, 420 + Math.random() * 700);
    };
    timer = setTimeout(loop, 600);
    return () => clearTimeout(timer);
  }, [launch, reduced, running]);

  const focus = active ? last[active] : undefined;
  const stageIndex = active ? STAGES.findIndex((s) => s.id === active) : -1;
  const successRate = totals.count ? (totals.count - totals.blocked - totals.declined) / totals.count : 0;

  const detail = useMemo(() => {
    if (!focus || !active) return null;
    const outcomeHere =
      stageIndex < 2 ? "In flight" :
      stageIndex === 2 ? (focus.outcome === "blocked" ? "Blocked" : "Passed") :
      stageIndex === 3 || stageIndex === 4 ? (focus.outcome === "declined" ? "Declined by issuer" : "Authorised") :
      "Captured";
    const latency = STAGES.slice(0, stageIndex + 1).reduce((a, s) => a + focus.latency[s.id], 0);
    return { outcomeHere, latency };
  }, [focus, active, stageIndex]);

  return (
    <div ref={root} className="relative">
      <div className={cn("relative grid gap-3", vertical ? "grid-cols-1" : "grid-cols-6")}>
        {/* the rail */}
        <div aria-hidden className={cn("absolute bg-gradient-to-r from-accent/0 via-accent/40 to-ok/40", vertical ? "left-[19px] top-6 bottom-6 w-px bg-gradient-to-b" : "left-[8%] right-[8%] top-[27px] h-px")} />
        {STAGES.map((s, i) => {
          const p = last[s.id];
          const isActive = active === s.id;
          return (
            <button
              key={s.id}
              data-stage={i}
              onPointerEnter={() => setActive(s.id)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(s.id)}
              onBlur={() => setActive(null)}
              className={cn(
                "group relative flex gap-3 rounded-md border bg-surface/80 p-3 text-left transition-colors duration-200",
                vertical ? "flex-row items-center" : "flex-col items-start",
                isActive ? "border-accent/50 bg-raised" : "border-line hover:border-line-strong",
              )}
              aria-describedby="pipeline-detail"
            >
              <span data-dot className={cn("relative grid size-[30px] shrink-0 place-items-center rounded-full border bg-bg font-mono text-[11px]", i === 2 ? "border-warn/50 text-warn" : i === 5 ? "border-ok/50 text-ok" : "border-line-strong text-muted")}>
                {i + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-medium leading-tight">{s.name}</span>
                <span className="mt-0.5 block truncate font-mono text-[10.5px] text-faint">{p ? p.id.slice(0, 12) + "…" : "waiting"}</span>
              </span>
            </button>
          );
        })}
        <div ref={layer} aria-hidden className="pointer-events-none absolute inset-0" />
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-[1.3fr_1fr]">
        <div id="pipeline-detail" aria-live="polite" className="min-h-[132px] rounded-md border border-line bg-surface/80 p-4">
          {focus && detail && active ? (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-3">
              <div className="col-span-2 sm:col-span-3 flex items-baseline justify-between gap-2">
                <dt className="sr-only">Stage</dt>
                <dd className="font-medium">{STAGES[stageIndex]!.name} <span className="font-normal text-faint">{STAGES[stageIndex]!.role}</span></dd>
              </div>
              <Item k="Transaction" v={<span className="font-mono text-xs">{focus.id}</span>} />
              <Item k="Method" v={focus.method} />
              <Item k="Amount" v={inr(focus.amount)} />
              <Item k="Risk score" v={<span className={focus.risk >= 85 ? "text-bad" : focus.risk >= 30 ? "text-warn" : "text-ok"}>{focus.risk}/100 · {riskLabel(focus.risk)}</span>} />
              <Item k="Status here" v={detail.outcomeHere} />
              <Item k="Latency so far" v={`${detail.latency} ms`} />
            </dl>
          ) : (
            <p className="text-[13px] leading-relaxed text-muted">
              Every dot is a payment. Violet ones settle, amber ones are declined by the bank, red ones are stopped by the risk model before they cost anyone money.
              <span className="mt-2 block text-faint">Point at a stage to inspect the last payment it handled.</span>
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line">
          <Stat k="Settled this visit" v={inr(totals.settled)} />
          <Stat k="Payments" v={totals.count.toLocaleString("en-IN")} />
          <Stat k="Success rate" v={totals.count ? `${(successRate * 100).toFixed(1)}%` : "—"} />
          <div className="flex items-center justify-between gap-2 bg-surface px-4 py-3">
            <div>
              <div className="text-[11px] text-faint">Stopped by risk</div>
              <div className="text-lg font-semibold tnum text-bad">{totals.blocked}</div>
            </div>
            <button onClick={() => setRunning((r) => !r)} className="rounded-sm border border-line-strong px-2 py-1 text-[11px] text-muted hover:text-fg" aria-pressed={!running}>
              {running ? "Pause" : "Resume"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Item({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-faint">{k}</dt>
      <dd className="truncate tnum">{v}</dd>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="bg-surface px-4 py-3">
      <div className="text-[11px] text-faint">{k}</div>
      <div className="text-lg font-semibold tnum">{v}</div>
    </div>
  );
}
