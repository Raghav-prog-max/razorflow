"use client";

import { useEffect } from "react";
import { Button, Panel } from "@/components/ui/primitives";

/** Keeps the sidebar and top bar when one dashboard page fails. */
export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <Panel>
      <div role="alert" className="grid place-items-center px-6 py-16 text-center">
        <div className="mb-3 grid size-9 place-items-center rounded-full bg-bad-soft text-bad" aria-hidden>!</div>
        <h1 className="text-[15px] font-medium">This page failed to load</h1>
        <p className="mt-1 max-w-md text-[13px] text-muted">The rest of the dashboard still works. Try again, or pick another page from the menu.</p>
        {error.digest && <p className="mt-1 font-mono text-[11px] text-faint">reference {error.digest}</p>}
        <Button className="mt-4" size="sm" onClick={reset}>Try again</Button>
      </div>
    </Panel>
  );
}
