"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/brand";
import { Spinner } from "@/components/ui/primitives";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";

const ROLES = [
  { key: "OWNER", name: "Owner", person: "Meera Kulkarni", can: "Everything, including security settings and team access." },
  { key: "ADMIN", name: "Admin", person: "Arjun Nair", can: "Everything except security settings." },
  { key: "FINANCE", name: "Finance", person: "Priya Menon", can: "Refunds, invoices, subscriptions and payouts. No API keys." },
  { key: "DEVELOPER", name: "Developer", person: "Ishaan Rao", can: "API keys and webhooks. Creates payments in test mode only." },
  { key: "SUPPORT", name: "Support", person: "Farhan Qureshi", can: "Looks up payments, issues refunds, reviews risky payments." },
  { key: "VIEWER", name: "Viewer", person: "Kavya Iyer", can: "Reads dashboards and payments. Can't change anything." },
] as const;

export default function DemoPage() {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function enter(role: string) {
    setPending(role);
    setError(null);
    try {
      await api("/auth/demo", { body: { role } });
      router.push("/dashboard");
    } catch (e) {
      setError((e as ApiError).message);
      setPending(null);
    }
  }
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-[880px] flex-col px-6 py-10">
      <Link href="/" aria-label="RazorFlow home"><Logo /></Link>
      <div className="my-auto py-14">
        <span className="inline-flex items-center gap-2 rounded-[5px] border border-warn/30 bg-warn-soft px-2 py-1 text-xs font-medium text-warn">
          <span className="size-1.5 animate-pulse rounded-full bg-warn" /> Demo environment
        </span>
        <h1 className="mt-5 text-[clamp(2rem,4vw,3rem)] font-semibold leading-[1.02] tracking-[-0.04em]">Who are you today?</h1>
        <p className="mt-3 max-w-[540px] text-[15px] text-muted">
          You’ll sign in to Kesar Bazaar, a fictional marketplace with a year of synthetic payments. A new payment arrives every few seconds. Each role sees and can do different things.
        </p>
        {error && <p role="alert" className="mt-6 rounded-sm border border-bad/30 bg-bad-soft px-3 py-2.5 text-[13px] text-bad">{error}</p>}
        <ul className="mt-10 grid gap-3 sm:grid-cols-2">
          {ROLES.map((r) => (
            <li key={r.key}>
              <button
                onClick={() => enter(r.key)}
                disabled={pending !== null}
                className={cn(
                  "group flex w-full items-start justify-between gap-4 rounded-md border bg-surface p-4 text-left transition-[border,background] duration-150 hover:border-accent/50 hover:bg-raised disabled:opacity-60",
                  r.key === "OWNER" ? "border-line-strong" : "border-line",
                )}
              >
                <span>
                  <span className="flex items-baseline gap-2"><span className="text-[15px] font-medium">{r.name}</span><span className="text-xs text-faint">{r.person}</span></span>
                  <span className="mt-1.5 block text-[13px] leading-relaxed text-muted">{r.can}</span>
                </span>
                <span className="mt-0.5 text-faint group-hover:text-accent">{pending === r.key ? <Spinner /> : "Enter"}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
