"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/brand";
import { Kbd } from "@/components/ui/primitives";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useEnvironment } from "@/stores/environment";
import { useUi } from "@/stores/ui";
import { Icon } from "./icons";
import { MOBILE_TABS, NAV, type NavItem } from "./nav";
import { CommandPalette } from "./palette";
import { useMe } from "./session";

function isActive(path: string, href: string) {
  if (href === "/dashboard") return path === "/dashboard";
  if (href === "/dashboard/developers") return path === href || path.startsWith("/dashboard/developers/docs") || path.startsWith("/dashboard/developers/playground");
  return path === href || path.startsWith(href + "/");
}

function useVisibleNav() {
  const me = useMe();
  const env = useEnvironment((s) => s.environment);
  const perms = me.permissions[env];
  const visible = (i: NavItem) => !i.permission || perms.includes(i.permission);
  return { groups: NAV.map((g) => ({ ...g, items: g.items.filter(visible) })), visible };
}

function Sidebar() {
  const path = usePathname();
  const me = useMe();
  const { groups } = useVisibleNav();
  return (
    <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col border-r border-line bg-bg lg:flex">
      <div className="flex h-14 items-center px-4"><Link href="/dashboard" aria-label="Overview"><Logo /></Link></div>
      <div className="mx-3 mb-2 rounded-sm border border-line bg-surface px-2.5 py-2">
        <div className="truncate text-[13px] font-medium">{me.merchant.name}</div>
        <div className="truncate text-[11px] text-faint">{me.merchant.gstin ? `GSTIN ${me.merchant.gstin}` : me.merchant.legalName}</div>
      </div>
      <nav aria-label="Dashboard" className="flex-1 overflow-y-auto px-2 pb-4">
        {groups.map((g) => (
          <div key={g.group} className="mt-4">
            <div className="px-2.5 pb-1.5 text-[11px] text-faint">{g.group}</div>
            <ul className="grid gap-px">
              {g.items.map((item) => {
                const active = isActive(path, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn("relative flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-[13px] transition-colors duration-150", active ? "bg-white/6 text-fg" : "text-muted hover:bg-white/4 hover:text-fg")}
                    >
                      {active && <motion.span layoutId="nav-bar" className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-accent" transition={{ duration: 0.2 }} />}
                      <Icon name={item.icon} className={active ? "text-accent" : undefined} />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}

function EnvironmentSwitch() {
  const { environment, setEnvironment } = useEnvironment();
  return (
    <div role="radiogroup" aria-label="Environment" className="flex h-8 items-center rounded-sm border border-line bg-surface p-0.5 text-[11px] font-semibold">
      {(["TEST", "LIVE"] as const).map((e) => (
        <button
          key={e} role="radio" aria-checked={environment === e} onClick={() => setEnvironment(e)}
          className={cn("h-full rounded-[4px] px-2.5 tracking-wide transition-colors", environment === e ? (e === "TEST" ? "bg-warn text-bg" : "bg-ok text-bg") : "text-faint hover:text-muted")}
        >
          {e === "TEST" ? "Test" : "Live"}
        </button>
      ))}
    </div>
  );
}

interface Health { status: "operational" | "degraded" | "down"; services: { ml: { ok: boolean; fallback: string | null } } }

function ApiStatus() {
  const { data, error } = useApi<Health>("/health", { refreshMs: 30_000 });
  const status = error ? "down" : data?.status ?? "operational";
  const label = status === "operational" ? "All systems normal" : status === "degraded" ? (data?.services.ml.ok ? "Degraded" : "Risk model offline, rules in use") : "API unreachable";
  return (
    <span className="hidden items-center gap-2 text-xs text-muted xl:flex" title={label} role="status">
      <span className={cn("relative size-2 rounded-full", status === "operational" ? "bg-ok" : status === "degraded" ? "bg-warn" : "bg-bad")}>
        {status === "operational" && <span className="absolute inset-0 animate-ping rounded-full bg-ok/60 [animation-duration:2.4s]" />}
      </span>
      {label}
    </span>
  );
}

interface Insight { id: string; severity: "INFO" | "SUCCESS" | "WARNING" | "CRITICAL"; title: string; detail: string; href?: string }

function Notifications() {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const { data } = useApi<Insight[]>("/intelligence/insights", { refreshMs: 60_000 });
  const items = (data ?? []).filter((i) => i.severity === "WARNING" || i.severity === "CRITICAL");
  const unread = items.filter((i) => !seen.includes(i.id)).length;
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => { setOpen((o) => !o); setSeen(items.map((i) => i.id)); }}
        aria-label={`Notifications${unread ? `, ${unread} new` : ""}`} aria-expanded={open}
        className="relative grid size-8 place-items-center rounded-sm text-muted hover:bg-white/5 hover:text-fg"
      >
        <Icon name="bell" />
        {unread > 0 && <span className="absolute right-1 top-1 grid min-w-3.5 place-items-center rounded-full bg-bad px-1 text-[9px] font-bold leading-3.5 text-white">{unread}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14 }}
            className="absolute right-0 top-10 z-50 w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-md border border-line-strong bg-overlay shadow-pop">
            <div className="border-b border-line px-4 py-2.5 text-[13px] font-medium">Needs attention</div>
            {items.length === 0 ? <p className="px-4 py-6 text-[13px] text-muted">Nothing needs you right now.</p> : (
              <ul className="max-h-96 divide-y divide-line overflow-y-auto">
                {items.map((i) => (
                  <li key={i.id}>
                    <Link href={i.href ?? "/dashboard/flow"} onClick={() => setOpen(false)} className="block px-4 py-3 hover:bg-white/4">
                      <div className="flex items-start gap-2.5">
                        <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", i.severity === "CRITICAL" ? "bg-bad" : "bg-warn")} />
                        <div><div className="text-[13px]">{i.title}</div><div className="mt-0.5 line-clamp-2 text-xs text-muted">{i.detail}</div></div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ProfileMenu() {
  const me = useMe();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const initials = me.user.name.split(" ").map((p) => p[0]).slice(0, 2).join("");
  async function signOut() {
    await api("/auth/logout", { method: "POST", body: {} }).catch(() => {});
    router.replace(me.demo ? "/demo" : "/login");
  }
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Account menu" className="grid size-8 place-items-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent ring-1 ring-accent/25 hover:ring-accent/50">
        {initials}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14 }}
            role="menu" className="absolute right-0 top-10 z-50 w-64 overflow-hidden rounded-md border border-line-strong bg-overlay p-1 shadow-pop">
            <div className="px-3 py-2.5">
              <div className="text-[13px] font-medium">{me.user.name}</div>
              <div className="truncate text-xs text-faint">{me.user.email}</div>
              <div className="mt-2 inline-flex rounded-[4px] bg-white/6 px-1.5 py-0.5 text-[11px] text-muted">{me.user.role.charAt(0) + me.user.role.slice(1).toLowerCase()}</div>
            </div>
            <div className="my-1 h-px bg-line" />
            <Link role="menuitem" href="/dashboard/settings" onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-sm px-3 py-2 text-[13px] text-muted hover:bg-white/5 hover:text-fg"><Icon name="security" />Security & sessions</Link>
            {me.demo && <Link role="menuitem" href="/demo" className="flex items-center gap-2.5 rounded-sm px-3 py-2 text-[13px] text-muted hover:bg-white/5 hover:text-fg"><Icon name="customers" />Switch demo role</Link>}
            <button role="menuitem" onClick={signOut} className="flex w-full items-center gap-2.5 rounded-sm px-3 py-2 text-[13px] text-muted hover:bg-white/5 hover:text-fg"><Icon name="logout" />Sign out</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Topbar({ onMenu }: { onMenu: () => void }) {
  const setPalette = useUi((s) => s.setPalette);
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-bg/85 px-4 backdrop-blur-md lg:px-6">
      <button onClick={onMenu} className="grid size-8 place-items-center rounded-sm text-muted lg:hidden" aria-label="Open navigation"><Icon name="menu" /></button>
      <Link href="/dashboard" className="lg:hidden" aria-label="Overview"><Logo compact /></Link>
      <button
        onClick={() => setPalette(true)}
        className="flex h-8 min-w-0 flex-1 items-center gap-2.5 rounded-sm border border-line bg-surface px-3 text-left text-[13px] text-faint transition-colors hover:border-line-strong sm:max-w-[420px]"
      >
        <Icon name="search" className="shrink-0" />
        <span className="truncate">Search or jump to…</span>
        <span className="ml-auto hidden gap-1 sm:flex"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
      </button>
      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <ApiStatus />
        <EnvironmentSwitch />
        <Notifications />
        <ProfileMenu />
      </div>
    </header>
  );
}

function MobileNav({ open, onOpen, onClose }: { open: boolean; onOpen: () => void; onClose: () => void }) {
  const path = usePathname();
  const { groups, visible } = useVisibleNav();
  useEffect(() => { onClose(); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden">
        {MOBILE_TABS.filter(visible).map((t) => {
          const active = isActive(path, t.href);
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined} className={cn("flex h-14 flex-col items-center justify-center gap-1 text-[10.5px]", active ? "text-fg" : "text-faint")}>
              <Icon name={t.icon} size={18} className={active ? "text-accent" : undefined} />{t.label}
            </Link>
          );
        })}
        <button onClick={onOpen} aria-label="More sections" className="flex h-14 flex-col items-center justify-center gap-1 text-[10.5px] text-faint">
          <Icon name="more" size={18} />More
        </button>
      </nav>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div className="absolute inset-0 bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
            <motion.div
              drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_, i) => { if (i.offset.y > 90) onClose(); }}
              initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ duration: 0.28, ease: [0.25, 1, 0.5, 1] }}
              role="dialog" aria-modal="true" aria-label="Navigation"
              className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-lg border-t border-line-strong bg-surface px-3 pb-[calc(env(safe-area-inset-bottom)+16px)]"
            >
              <div className="sticky top-0 flex justify-center bg-surface py-3"><span className="h-1 w-10 rounded-full bg-white/15" /></div>
              {groups.map((g) => (
                <div key={g.group} className="mb-3">
                  <div className="px-2 pb-1 text-[11px] text-faint">{g.group}</div>
                  <ul className="grid grid-cols-2 gap-1">
                    {g.items.map((i) => (
                      <li key={i.href}>
                        <Link href={i.href} className={cn("flex h-11 items-center gap-2.5 rounded-sm px-3 text-[14px]", isActive(path, i.href) ? "bg-white/7 text-fg" : "text-muted")}><Icon name={i.icon} />{i.label}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismiss);
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-20 right-4 z-[70] grid w-[min(380px,calc(100vw-32px))] gap-2 lg:bottom-6">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div key={t.id} layout initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.2 }}
            className="pointer-events-auto flex items-start gap-3 rounded-md border border-line-strong bg-overlay px-4 py-3 shadow-pop">
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", t.tone === "ok" ? "bg-ok" : t.tone === "bad" ? "bg-bad" : "bg-info")} />
            <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{t.title}</div>{t.detail && <div className="mt-0.5 text-xs text-muted">{t.detail}</div>}</div>
            <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-faint hover:text-fg"><Icon name="close" size={14} /></button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const environment = useEnvironment((s) => s.environment);
  const [menu, setMenu] = useState(false);
  return (
    <div id="app-root" className="flex min-h-dvh">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        {(me.demo || environment === "TEST") && (
          <div className={cn("flex h-7 items-center justify-center gap-2 text-[11.5px] font-medium", environment === "TEST" ? "bg-warn text-bg" : "bg-accent-soft text-accent")} role="note">
            {environment === "TEST" ? "Test mode: nothing here is real, and nothing affects live data." : "Demo environment: synthetic data, with simulated payments arriving live."}
          </div>
        )}
        <Topbar onMenu={() => setMenu(true)} />
        <main id="main" className="flex-1 px-4 pb-24 pt-6 lg:px-8 lg:pb-12">{children}</main>
      </div>
      <MobileNav open={menu} onOpen={() => setMenu(true)} onClose={() => setMenu(false)} />
      <CommandPalette />
      <Toasts />
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold tracking-[-0.025em]">{title}</h1>
        {description && <p className="mt-1 max-w-[640px] text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
