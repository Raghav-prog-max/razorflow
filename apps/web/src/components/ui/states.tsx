"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { ApiError } from "@/lib/api";
import { Button, Skeleton } from "./primitives";

export function EmptyState({ title, body, action }: { title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid place-items-center px-6 py-14 text-center">
      <div className="mb-4 grid size-10 place-items-center rounded-md border border-line bg-raised text-faint" aria-hidden>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M2 6h14M2 6l2-4h10l2 4M2 6v9h14V6" stroke="currentColor" strokeWidth="1.3" /></svg>
      </div>
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="mt-1 max-w-sm text-[13px] text-muted">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Every error says what happened and offers the next step. */
export function ErrorState({ error, retry }: { error: ApiError | Error; retry?: () => void }) {
  const e = error as ApiError;
  const forbidden = e.status === 403;
  const network = e.status === 0;
  return (
    <div role="alert" className="grid place-items-center px-6 py-12 text-center">
      <div className="mb-3 grid size-9 place-items-center rounded-full bg-bad-soft text-bad" aria-hidden>!</div>
      <h3 className="text-sm font-medium">{forbidden ? "Your role can't see this" : network ? "RazorFlow is unreachable" : "This didn't load"}</h3>
      <p className="mt-1 max-w-md text-[13px] text-muted">{e.message}</p>
      {e.requestId && <p className="mt-1 font-mono text-[11px] text-faint">request {e.requestId}</p>}
      <div className="mt-4 flex gap-2">
        {retry && !forbidden && <Button size="sm" onClick={retry}>Try again</Button>}
        {forbidden && <Link href="/dashboard/settings" className="text-xs text-accent hover:underline">See your role’s permissions</Link>}
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="divide-y divide-line">
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-4 px-4 py-3.5">
          {Array.from({ length: cols }, (_, c) => <Skeleton key={c} className={c === 0 ? "h-3.5 w-28" : c === cols - 1 ? "ml-auto h-3.5 w-16" : "h-3.5 flex-1"} />)}
        </div>
      ))}
    </div>
  );
}

export function ChartSkeleton({ height = 220 }: { height?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading chart" className="flex items-end gap-1.5" style={{ height }}>
      {Array.from({ length: 24 }, (_, i) => <div key={i} className="skeleton flex-1 rounded-[3px]" style={{ height: `${30 + ((i * 37) % 60)}%` }} />)}
    </div>
  );
}
