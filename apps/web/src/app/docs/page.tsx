import type { Metadata } from "next";
import Link from "next/link";
import { ApiReference, DOC_SECTIONS } from "@/components/app/api-reference";
import { Logo } from "@/components/brand";

export const metadata: Metadata = { title: "API reference", description: "Create payments, links, invoices and payouts with the RazorFlow API." };

export default function DocsPage() {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
          <Link href="/" aria-label="RazorFlow home"><Logo /></Link>
          <nav className="flex items-center gap-5 text-[13px] text-muted">
            <Link href="/demo" className="hover:text-fg">Explore the demo</Link>
            <Link href="/signup" className="rounded-sm bg-fg px-3 py-1.5 font-medium text-bg">Start building</Link>
          </nav>
        </div>
      </header>
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="hidden lg:block">
          <ul className="sticky top-24 grid gap-1.5 text-[13px]">
            {DOC_SECTIONS.map(([id, t]) => <li key={id}><a href={`#${id}`} className="text-muted hover:text-fg">{t}</a></li>)}
          </ul>
        </nav>
        <main id="main">
          <h1 className="mb-2 text-3xl font-semibold tracking-tight">API reference</h1>
          <p className="mb-10 text-muted">REST over HTTPS, JSON in and out, amounts in paise.</p>
          <ApiReference />
        </main>
      </div>
    </div>
  );
}
