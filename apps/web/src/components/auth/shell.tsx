import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,560px)]">
      <aside className="relative hidden overflow-hidden border-r border-line bg-surface lg:block">
        <div aria-hidden className="grid-bg absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
        <div className="relative flex h-full flex-col justify-between p-10">
          <Link href="/" aria-label="RazorFlow home"><Logo /></Link>
          <figure className="max-w-md">
            <blockquote className="text-[22px] font-medium leading-snug tracking-[-0.02em]">
              “Settlements match the ledger to the paisa, and the risk queue is short enough to clear before lunch.”
            </blockquote>
            <figcaption className="mt-4 text-[13px] text-faint">What the demo’s finance lead would say, if she were real.</figcaption>
          </figure>
          <p className="text-xs text-faint">Synthetic data only. No real money moves through RazorFlow.</p>
        </div>
      </aside>
      <main id="main" className="flex flex-col px-6 py-10 sm:px-12">
        <Link href="/" className="lg:hidden" aria-label="RazorFlow home"><Logo /></Link>
        <div className="my-auto w-full max-w-[380px] py-12 lg:mx-auto">
          <h1 className="text-[26px] font-semibold tracking-[-0.03em]">{title}</h1>
          {subtitle && <p className="mt-2 text-[14px] text-muted">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
        {footer && <div className="text-center text-[13px] text-muted lg:mx-auto lg:max-w-[380px]">{footer}</div>}
      </main>
    </div>
  );
}
