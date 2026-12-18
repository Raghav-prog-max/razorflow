"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDebounced, useHotkey } from "@/hooks/misc";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { inr } from "@/lib/format";
import { useEnvironment } from "@/stores/environment";
import { useUi } from "@/stores/ui";
import { Icon, type IconName } from "./icons";
import { ALL_NAV } from "./nav";
import { useMe } from "./session";

interface Command {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: IconName;
  run: () => void;
}

interface SearchResult {
  payments: { id: string; amount: number; status: string; customer?: { name: string } | null }[];
  customers: { id: string; name: string; email: string; city?: string }[];
  invoices: { id: string; number: string; total: number; status: string }[];
  payouts: { id: string; recipientName: string; amount: number; status: string }[];
  links: { id: string; description: string; amount: number; status: string }[];
}

/** ⌘K: jump anywhere, run an action, or find a payment, customer, invoice, payout or link by id or name. */
export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPalette);
  const router = useRouter();
  const me = useMe();
  const { environment, setEnvironment } = useEnvironment();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [found, setFound] = useState<{ key: string; data: SearchResult | null } | null>(null);
  const debounced = useDebounced(q.trim(), 180);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useHotkey("mod+k", useCallback((e) => { e.preventDefault(); setOpen(!useUi.getState().paletteOpen); }, [setOpen]), true);
  useHotkey("/", useCallback((e) => { e.preventDefault(); setOpen(true); }, [setOpen]));

  // Fresh state each time the palette opens, set while rendering rather than in an effect.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setQ(""); setActive(0); setFound(null); }
  }
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 20); }, [open]);

  // Results are stored with the query they answer; stale ones are simply not shown.
  const searchKey = `${environment}:${debounced}`;
  const results = debounced.length >= 2 && found?.key === searchKey ? found.data : null;
  const searching = debounced.length >= 2 && found?.key !== searchKey;
  useEffect(() => {
    if (debounced.length < 2) return;
    const ctrl = new AbortController();
    api<SearchResult>(`/search?q=${encodeURIComponent(debounced)}`, { signal: ctrl.signal })
      .then((r) => { setFound({ key: searchKey, data: r.data }); setActive(0); })
      .catch(() => { if (!ctrl.signal.aborted) setFound({ key: searchKey, data: null }); });
    return () => ctrl.abort();
  }, [debounced, searchKey]);

  const go = useCallback((href: string) => { setOpen(false); router.push(href); }, [router, setOpen]);

  const commands = useMemo<Command[]>(() => {
    const perms = me.permissions[environment];
    const pages: Command[] = ALL_NAV.filter((n) => !n.permission || perms.includes(n.permission)).map((n) => ({
      id: `nav:${n.href}`, group: "Go to", label: n.label, hint: n.keywords, icon: n.icon, run: () => go(n.href),
    }));
    const actions: Command[] = [
      perms.includes("payments:write") && { id: "a:pay", group: "Actions", label: "Create a payment", icon: "plus" as IconName, run: () => go("/dashboard/payments?new=1") },
      perms.includes("links:write") && { id: "a:link", group: "Actions", label: "Create a payment link", icon: "links" as IconName, run: () => go("/dashboard/links?new=1") },
      perms.includes("invoices:write") && { id: "a:inv", group: "Actions", label: "Create an invoice", icon: "invoices" as IconName, run: () => go("/dashboard/invoices/new") },
      perms.includes("payouts:write") && { id: "a:payout", group: "Actions", label: "Send a payout", icon: "payouts" as IconName, run: () => go("/dashboard/payouts?new=1") },
      { id: "a:ask", group: "Actions", label: "Ask the Flow models a question", icon: "flow" as IconName, run: () => go("/dashboard/flow") },
      { id: "a:env", group: "Actions", label: `Switch to ${environment === "LIVE" ? "test" : "live"} mode`, icon: "refresh" as IconName, run: () => { setEnvironment(environment === "LIVE" ? "TEST" : "LIVE"); setOpen(false); } },
    ].filter(Boolean) as Command[];
    const found: Command[] = results ? [
      ...results.payments.map((p) => ({ id: p.id, group: "Payments", label: `${p.id} · ${inr(p.amount)}`, hint: `${p.customer?.name ?? ""} ${p.status.toLowerCase()}`, icon: "payments" as IconName, run: () => go(`/dashboard/payments/${p.id}`) })),
      ...results.customers.map((c) => ({ id: c.id, group: "Customers", label: c.name, hint: `${c.email}${c.city ? " · " + c.city : ""}`, icon: "customers" as IconName, run: () => go(`/dashboard/customers/${c.id}`) })),
      ...results.invoices.map((i) => ({ id: i.id, group: "Invoices", label: `${i.number} · ${inr(i.total)}`, hint: i.status.toLowerCase(), icon: "invoices" as IconName, run: () => go(`/dashboard/invoices/${i.id}`) })),
      ...results.payouts.map((p) => ({ id: p.id, group: "Payouts", label: `${p.recipientName} · ${inr(p.amount)}`, hint: `${p.id} ${p.status.toLowerCase()}`, icon: "payouts" as IconName, run: () => go(`/dashboard/payouts?focus=${p.id}`) })),
      ...results.links.map((l) => ({ id: l.id, group: "Payment links", label: `${l.description} · ${inr(l.amount)}`, hint: `${l.id} ${l.status.toLowerCase()}`, icon: "links" as IconName, run: () => go(`/dashboard/links?focus=${l.id}`) })),
    ] : [];
    const needle = q.trim().toLowerCase();
    const match = (c: Command) => !needle || `${c.label} ${c.hint ?? ""}`.toLowerCase().includes(needle);
    return [...found, ...actions.filter(match), ...pages.filter(match)];
  }, [me, environment, results, q, go, setEnvironment, setOpen]);

  useEffect(() => {
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(commands.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); commands[active]?.run(); }
    else if (e.key === "Escape") setOpen(false);
  };

  if (typeof document === "undefined") return null;
  let lastGroup = "";
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]">
          <motion.div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} onClick={() => setOpen(false)} />
          <motion.div
            role="dialog" aria-modal="true" aria-label="Command palette"
            initial={{ opacity: 0, y: -8, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.985 }} transition={{ duration: 0.16, ease: [0.25, 1, 0.5, 1] }}
            className="relative w-full max-w-[620px] overflow-hidden rounded-lg border border-line-strong bg-surface shadow-pop"
          >
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Icon name="search" className="text-faint" />
              <input
                ref={input}
                value={q}
                onChange={(e) => { setQ(e.target.value); setActive(0); }}
                onKeyDown={onKey}
                placeholder="Search payments, customers, invoices… or type a command"
                className="h-13 flex-1 bg-transparent text-[14px] outline-none placeholder:text-faint"
                role="combobox"
                aria-expanded="true"
                aria-controls="palette-list"
                aria-activedescendant={commands[active] ? `cmd-${active}` : undefined}
              />
              {searching && <span className="size-3 animate-spin rounded-full border border-faint border-r-transparent" aria-label="Searching" />}
            </div>
            <ul ref={list} id="palette-list" role="listbox" className="max-h-[min(60vh,440px)] overflow-y-auto p-1.5">
              {commands.length === 0 && <li className="px-3 py-8 text-center text-[13px] text-muted">Nothing matches “{q}”. Try a payment id like pay_… or a customer’s name.</li>}
              {commands.map((c, i) => {
                const header = c.group !== lastGroup ? c.group : null;
                lastGroup = c.group;
                return (
                  <li key={c.id} role="presentation">
                    {header && <div className="px-2.5 pb-1 pt-2.5 text-[11px] text-faint">{header}</div>}
                    <div
                      id={`cmd-${i}`} data-i={i} role="option" aria-selected={i === active}
                      onPointerMove={() => setActive(i)} onClick={() => c.run()}
                      className={cn("flex cursor-pointer items-center gap-3 rounded-sm px-2.5 py-2 text-[13px]", i === active ? "bg-white/7 text-fg" : "text-muted")}
                    >
                      <Icon name={c.icon} className="shrink-0" />
                      <span className="truncate">{c.label}</span>
                      {c.group !== "Go to" && c.hint && <span className="ml-auto truncate pl-3 text-xs text-faint">{c.hint}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-faint">
              <span>↑↓ to move</span><span>Enter to open</span><span>Esc to close</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
