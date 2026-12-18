"use client";

import { useState } from "react";
import { useCan, useMe } from "@/components/app/session";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, Mono, Panel, Segmented } from "@/components/ui/primitives";
import { ErrorState, TableSkeleton } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, dateTime, pct, titleCase } from "@/lib/format";
import { useEnvironment } from "@/stores/environment";
import { toast } from "@/stores/ui";

interface Session { id: string; userAgent: string; ip: string; city: string | null; createdAt: string; expiresAt: string; current: boolean }
interface LogRow { id: string; action: string; user: string | null; target: string; ip: string; at: string }
interface Overview {
  users: { id: string; name: string; email: string; role: string; two_factor: boolean; last_login_at: string | null }[];
  two_factor_coverage: number;
  api_keys: { id: string; name: string; masked: string; environment: string; state: "active" | "idle" | "revoked"; age_days: number; lastUsedAt: string | null }[];
  webhooks: { id: string; url: string; environment: string; secret: string; signing: string; enabled: boolean }[];
  login_activity: LogRow[]; audit_log: LogRow[];
}

/** "Mozilla/5.0 (Windows NT 10.0…) Chrome/131…" → "Chrome on Windows". */
function device(ua: string) {
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : /curl\//.test(ua) ? "curl" : "A browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

const ROLE_NOTE: Record<string, string> = {
  OWNER: "Everything, including team and security settings.",
  ADMIN: "Everything except changing security settings.",
  DEVELOPER: "Reads everything; writes payments and links in TEST only; manages keys and webhooks.",
  FINANCE: "Payments, refunds, invoices, subscriptions and payouts.",
  SUPPORT: "Reads everything; refunds, links and fraud reviews.",
  VIEWER: "Read-only.",
};

function Sessions() {
  const { data, error, reload } = useApi<Session[]>("/security/sessions");
  const [busy, setBusy] = useState<string | null>(null);
  async function end(s: Session) {
    setBusy(s.id);
    try {
      await api(`/security/sessions/${s.id}/revoke`, { body: {} });
      toast({ tone: "ok", title: "Session ended", detail: `${device(s.userAgent)} is signed out.` });
      await reload();
    } catch (e) { toast({ tone: "bad", title: "Couldn't end the session", detail: (e as ApiError).message }); }
    finally { setBusy(null); }
  }
  return (
    <Panel title="Your sessions" description="Where you're signed in. End any you don't recognise." bodyClassName="p-0">
      {error ? <ErrorState error={error} retry={reload} /> : !data ? <TableSkeleton rows={2} cols={3} /> : (
        <ul className="divide-y divide-line">
          {data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]">
              <div><div className="flex items-center gap-2">{device(s.userAgent)}{s.current && <Badge tone="ok">This device</Badge>}</div><div className="text-xs text-faint">{s.city ?? s.ip} · signed in {ago(s.createdAt)} · expires {dateTime(s.expiresAt)}</div></div>
              {!s.current && <Button size="sm" variant="ghost" loading={busy === s.id} onClick={() => end(s)}>End session</Button>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Log({ rows }: { rows: LogRow[] }) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((l) => (
        <li key={l.id} className="grid grid-cols-[1fr_auto] gap-x-3 px-4 py-2 text-[13px]">
          <span className="min-w-0 truncate"><Mono className={cn(l.action.includes("failed") || l.action.includes("revoked") ? "text-warn" : "text-fg")}>{l.action}</Mono> <span className="text-muted">{l.target}</span></span>
          <span className="text-xs text-faint">{ago(l.at)}</span>
          <span className="col-span-2 text-xs text-faint">{l.user ?? "API key or system"} · {l.ip || "—"}</span>
        </li>
      ))}
    </ul>
  );
}

function SecurityCenter() {
  const { data, error, reload } = useApi<Overview>("/security/overview");
  const [log, setLog] = useState<"audit" | "logins">("audit");
  if (error) return <Panel><ErrorState error={error} retry={reload} /></Panel>;
  if (!data) return <div className="skeleton h-96" />;
  const without2fa = data.users.filter((u) => !u.two_factor);
  const stale = data.api_keys.filter((k) => k.state !== "revoked" && k.age_days > 180);
  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-4">
        {[
          ["Two-factor coverage", pct(data.two_factor_coverage, 0), data.two_factor_coverage < 1],
          ["Active API keys", String(data.api_keys.filter((k) => k.state === "active").length), false],
          ["Keys older than 180 days", String(stale.length), stale.length > 0],
          ["Webhook endpoints", String(data.webhooks.length), false],
        ].map(([k, v, warn]) => <div key={k as string} className="flex flex-col-reverse bg-surface px-4 py-3"><dt className="text-xs text-muted">{k}</dt><dd className={cn("text-lg font-semibold tnum", warn && "text-warn")}>{v}</dd></div>)}
      </dl>
      {(without2fa.length > 0 || stale.length > 0) && (
        <div role="status" className="grid gap-1 rounded-md border border-warn/30 bg-warn-soft px-4 py-3 text-[13px]">
          {without2fa.length > 0 && <p><span className="font-medium text-warn">Two-factor is off for {without2fa.map((u) => u.name).join(", ")}.</span> <span className="text-muted">Ask them to turn it on from their profile.</span></p>}
          {stale.length > 0 && <p><span className="font-medium text-warn">{stale.length} key{stale.length > 1 ? "s are" : " is"} over six months old.</span> <span className="text-muted">Rotate them: create a replacement, deploy it, then revoke the old one.</span></p>}
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Team" bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {data.users.map((u) => (
              <li key={u.id} className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5 text-[13px]">
                <div className="min-w-0"><div className="flex items-center gap-2">{u.name}<Badge>{titleCase(u.role)}</Badge></div><div className="truncate text-xs text-faint">{u.email} · {u.last_login_at ? `last in ${ago(u.last_login_at)}` : "never signed in"}</div></div>
                {u.two_factor ? <Badge tone="ok">2FA on</Badge> : <Badge tone="warn">2FA off</Badge>}
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Credentials" description="Masked. Full secrets are never stored or shown again." bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {data.api_keys.map((k) => (
              <li key={k.id} className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5 text-[13px]">
                <div className="min-w-0"><div className="truncate">{k.name}</div><Mono className="text-muted">{k.masked}</Mono></div>
                <div className="text-right text-xs"><Badge tone={k.state === "active" ? "ok" : k.state === "revoked" ? "bad" : "neutral"}>{titleCase(k.state)}</Badge><div className="mt-0.5 text-faint">{k.environment} · {k.age_days} days old</div></div>
              </li>
            ))}
            {data.webhooks.map((w) => (
              <li key={w.id} className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5 text-[13px]">
                <div className="min-w-0"><Mono className="block truncate text-fg">{w.url}</Mono><Mono className="text-muted">{w.secret}</Mono></div>
                <div className="text-right text-xs text-faint">{w.signing}<div>{w.environment}</div></div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <Panel title="Activity" actions={<Segmented label="Log" value={log} onChange={setLog} options={[{ value: "audit", label: "Audit log" }, { value: "logins", label: "Sign-ins" }]} />} bodyClassName="p-0">
        <Log rows={log === "audit" ? data.audit_log : data.login_activity} />
      </Panel>
    </div>
  );
}

export default function SettingsPage() {
  const me = useMe();
  const env = useEnvironment((s) => s.environment);
  const canSecurity = useCan("security:read");
  return (
    <>
      <PageHeader title="Settings" description="Your profile, your sessions, and the security of this account." />
      <div className="mb-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel title="Profile">
          <dl className="grid gap-3 text-[13px] sm:grid-cols-2">
            {[["Name", me.user.name], ["Email", me.user.email], ["Business", me.merchant.legalName], ["GSTIN", me.merchant.gstin ?? "—"]].map(([k, v]) => <div key={k} className="flex flex-col-reverse"><dt className="text-xs text-faint">{k}</dt><dd className="truncate">{v}</dd></div>)}
          </dl>
          <div className="mt-4 border-t border-line pt-4">
            <div className="flex items-center gap-2 text-[13px]">Role <Badge tone="accent">{titleCase(me.user.role)}</Badge></div>
            <p className="mt-1 text-[13px] text-muted">{ROLE_NOTE[me.user.role]}</p>
            <details className="mt-2 text-xs text-faint">
              <summary className="cursor-pointer hover:text-muted">Permissions in {env}</summary>
              <div className="mt-2 flex flex-wrap gap-1">{me.permissions[env].map((p) => <Badge key={p}>{p}</Badge>)}</div>
            </details>
          </div>
        </Panel>
        <Sessions />
      </div>
      {canSecurity ? <SecurityCenter /> : <Panel title="Security centre"><p className="text-[13px] text-muted">Team, credentials and the audit log are visible to Owners and Admins.</p></Panel>}
    </>
  );
}
