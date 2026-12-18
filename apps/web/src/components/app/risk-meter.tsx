"use client";

import { motion } from "framer-motion";
import { Badge } from "@/components/ui/primitives";

export interface Reason { feature: string; label: string; contribution: number }

const tone = (s: number) => (s >= 85 ? "#f2555a" : s >= 60 ? "#f2555a" : s >= 30 ? "#f5b544" : "#3dd68c");
export const levelOf = (s: number) => (s >= 60 ? "High" : s >= 30 ? "Medium" : "Low");

/** A score out of 100 as an arc, with the policy bands (30, 60, 85) marked. */
export function RiskGauge({ score, size = 148 }: { score: number; size?: number }) {
  const r = 58, c = Math.PI * r;
  return (
    <svg width={size} height={size * 0.62} viewBox="0 0 148 92" role="img" aria-label={`Risk score ${score} out of 100, ${levelOf(score).toLowerCase()}`}>
      <path d="M16 80a58 58 0 01116 0" fill="none" stroke="rgb(255 255 255 / 0.06)" strokeWidth="10" strokeLinecap="round" />
      <motion.path d="M16 80a58 58 0 01116 0" fill="none" stroke={tone(score)} strokeWidth="10" strokeLinecap="round"
        strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - score / 100) }} transition={{ duration: 0.7, ease: [0.25, 1, 0.5, 1] }} />
      {[30, 60, 85].map((t) => {
        const a = Math.PI * (1 - t / 100);
        return <line key={t} x1={74 + Math.cos(a) * 49} y1={80 - Math.sin(a) * 49} x2={74 + Math.cos(a) * 67} y2={80 - Math.sin(a) * 67} stroke="#07080a" strokeWidth="2" />;
      })}
      <text x="74" y="74" textAnchor="middle" className="fill-fg text-[30px] font-semibold tnum">{score}</text>
      <text x="74" y="90" textAnchor="middle" className="fill-faint text-[9.5px]">out of 100</text>
    </svg>
  );
}

/** Each reason's share of the score, as the model's occlusion explanation reports it. */
export function Reasons({ reasons }: { reasons: Reason[] }) {
  if (!reasons.length) return <p className="text-[13px] text-muted">Nothing in this payment raised the score.</p>;
  const max = Math.max(...reasons.map((r) => Math.abs(r.contribution)), 1);
  return (
    <ul className="grid gap-2">
      {reasons.map((r) => (
        <li key={r.feature} className="grid gap-1">
          <div className="flex justify-between gap-3 text-[13px]"><span className="text-muted">{r.label}</span><span className="tnum text-fg">+{r.contribution}</span></div>
          <div className="h-1 overflow-hidden rounded-full bg-white/5"><motion.div className="h-full rounded-full bg-warn" initial={{ width: 0 }} animate={{ width: `${(Math.abs(r.contribution) / max) * 100}%` }} transition={{ duration: 0.5 }} /></div>
        </li>
      ))}
    </ul>
  );
}

export function DecisionBadge({ decision }: { decision: string }) {
  const map: Record<string, ["ok" | "warn" | "bad", string]> = { APPROVE: ["ok", "Approved"], REVIEW: ["warn", "Held for review"], BLOCK: ["bad", "Blocked"] };
  const [t, l] = map[decision] ?? ["ok", decision];
  return <Badge tone={t} dot>{l}</Badge>;
}
