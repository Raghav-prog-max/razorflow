import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand";

/**
 * A full-page error: the status as a large number, what happened in plain words,
 * and the one or two ways forward. Used by 404, 401, 403 and 500.
 */
export function ErrorScreen({ code, title, body, actions, detail }: { code: string; title: string; body: string; actions: ReactNode; detail?: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr]">
      <header className="mx-auto flex h-14 w-full max-w-5xl items-center px-5"><Link href="/" aria-label="RazorFlow home"><Logo /></Link></header>
      <main id="main" className="mx-auto grid w-full max-w-5xl content-center gap-10 px-5 pb-24 md:grid-cols-[auto_1fr] md:items-center">
        <div aria-hidden className="font-mono text-[96px] font-medium leading-none tracking-tighter text-white/10 md:text-[144px]">{code}</div>
        <div className="max-w-md">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-muted">{body}</p>
          <div className="mt-6 flex flex-wrap gap-2">{actions}</div>
          {detail && <div className="mt-6 text-xs text-faint">{detail}</div>}
        </div>
      </main>
    </div>
  );
}

export const primary = "inline-flex h-9 items-center rounded-sm bg-fg px-3.5 text-[13px] font-medium text-bg hover:bg-fg/90";
export const secondary = "inline-flex h-9 items-center rounded-sm border border-line-strong px-3.5 text-[13px] hover:bg-white/5";
