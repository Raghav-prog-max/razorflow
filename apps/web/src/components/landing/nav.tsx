"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { Logo } from "@/components/brand";

const LINKS = [
  { href: "#platform", label: "Platform" },
  { href: "#risk", label: "Risk models" },
  { href: "#developers", label: "Developers" },
  { href: "#security", label: "Security" },
];

export function MarketingNav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={cn("fixed inset-x-0 top-0 z-40 border-b transition-colors duration-300", scrolled || open ? "border-line bg-bg/85 backdrop-blur-md" : "border-transparent")}>
      <nav className="mx-auto flex h-15 max-w-[1200px] items-center justify-between px-5" aria-label="Main">
        <Link href="/" aria-label="RazorFlow home"><Logo /></Link>
        <ul className="hidden items-center gap-7 text-[13px] text-muted md:flex">
          {LINKS.map((l) => <li key={l.href}><a href={l.href} className="transition-colors hover:text-fg">{l.label}</a></li>)}
          <li><Link href="/docs" className="transition-colors hover:text-fg">Docs</Link></li>
        </ul>
        <div className="hidden items-center gap-2 md:flex">
          <Link href="/login" className="rounded-sm px-3 py-1.5 text-[13px] text-muted hover:text-fg">Sign in</Link>
          <Link href="/demo" className="rounded-sm bg-fg px-3.5 py-1.5 text-[13px] font-medium text-bg hover:bg-white">Explore the demo</Link>
        </div>
        <button className="grid size-9 place-items-center rounded-sm text-muted md:hidden" aria-expanded={open} aria-controls="mnav" aria-label="Menu" onClick={() => setOpen((o) => !o)}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden><path d={open ? "M4 4l10 10M14 4L4 14" : "M2 5h14M2 9h14M2 13h14"} stroke="currentColor" strokeWidth="1.5" /></svg>
        </button>
      </nav>
      {open && (
        <div id="mnav" className="border-t border-line px-5 pb-5 md:hidden">
          <ul className="grid py-2 text-[15px]">
            {LINKS.map((l) => <li key={l.href}><a onClick={() => setOpen(false)} href={l.href} className="block py-2.5 text-muted">{l.label}</a></li>)}
            <li><Link href="/docs" className="block py-2.5 text-muted">Docs</Link></li>
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <Link href="/login" className="rounded-sm border border-line-strong py-2.5 text-center text-sm">Sign in</Link>
            <Link href="/demo" className="rounded-sm bg-fg py-2.5 text-center text-sm font-medium text-bg">Explore the demo</Link>
          </div>
        </div>
      )}
    </header>
  );
}
