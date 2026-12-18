"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Icon } from "@/components/app/icons";
import { Json } from "@/components/app/json";
import { useCan } from "@/components/app/session";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, CopyButton, Field, Input, Panel, Select, Textarea } from "@/components/ui/primitives";
import { useApi } from "@/hooks/use-api";
import { idempotencyKey } from "@/lib/api";
import { cn } from "@/lib/cn";
import { pct } from "@/lib/format";
import { useEnvironment } from "@/stores/environment";

interface Op { id: string; method: "GET" | "POST"; path: string; label: string; permission: string; params?: string; body?: unknown; idempotent?: boolean }
const OPS: Op[] = [
  { id: "list", method: "GET", path: "/payments", params: "limit=3&status=CAPTURED", label: "List payments", permission: "payments:read" },
  { id: "one", method: "GET", path: "/payments/{id}", label: "Retrieve a payment", permission: "payments:read" },
  { id: "create", method: "POST", path: "/payments", label: "Create a payment", permission: "payments:write", idempotent: true, body: { amount: 49900, customer_id: "", method: "UPI", description: "Playground test payment" } },
  { id: "link", method: "POST", path: "/links", label: "Create a payment link", permission: "links:write", body: { amount: 99900, description: "Playground test link", expires_in_days: 1 } },
  { id: "customers", method: "GET", path: "/customers", params: "limit=3", label: "List customers", permission: "customers:read" },
  { id: "health", method: "GET", path: "/health", label: "API health", permission: "" },
];

interface Result { status: number; ms: number; headers: [string, string][]; body: unknown }

/** Sends real requests to the API with your dashboard session. Writes are allowed in TEST only. */
function Playground() {
  const env = useEnvironment((s) => s.environment);
  const [opId, setOpId] = useState("list");
  const op = OPS.find((o) => o.id === opId)!;
  const [params, setParams] = useState(op.params ?? "");
  const [pathId, setPathId] = useState("");
  const [body, setBody] = useState(op.body ? JSON.stringify(op.body, null, 2) : "");
  const [idem, setIdem] = useState(idempotencyKey());
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const allowed = useCan(op.permission) || !op.permission;
  const firstCustomer = useApi<{ id: string }[]>("/customers?limit=1");
  const firstPayment = useApi<{ id: string }[]>("/payments?limit=1");

  const pick = (id: string) => {
    const o = OPS.find((x) => x.id === id)!;
    setOpId(id); setParams(o.params ?? ""); setRes(null); setErr(null); setIdem(idempotencyKey());
    const b = o.body && o.id === "create" ? { ...(o.body as object), customer_id: firstCustomer.data?.[0]?.id ?? "" } : o.body;
    setBody(b ? JSON.stringify(b, null, 2) : "");
    if (o.path.includes("{id}")) setPathId(firstPayment.data?.[0]?.id ?? "");
  };

  const path = op.path.replace("{id}", pathId || "{id}") + (op.method === "GET" && params ? `?${params}` : "");
  const writeInLive = op.method === "POST" && env === "LIVE";
  const curl = useMemo(() => [
    `curl${op.method === "POST" ? " -X POST" : ""} https://api.razorflow.example/v1${path}`,
    `  -H "Authorization: Bearer $RAZORFLOW_${env}_KEY"`,
    ...(op.method === "POST" ? [`  -H "Content-Type: application/json"`] : []),
    ...(op.idempotent ? [`  -H "Idempotency-Key: ${idem}"`] : []),
    ...(op.method === "POST" && body ? [`  -d '${body.replace(/\s*\n\s*/g, " ")}'`] : []),
  ].join(" \\\n"), [op, path, env, idem, body]);

  async function send() {
    setErr(null); setRes(null);
    let parsed: unknown;
    if (op.method === "POST") { try { parsed = JSON.parse(body || "{}"); } catch { setErr("The body isn't valid JSON."); return; } }
    setBusy(true);
    const started = performance.now();
    try {
      const r = await fetch(`/api${path}`, {
        method: op.method, credentials: "same-origin",
        headers: { "x-environment": env, ...(op.method === "POST" ? { "content-type": "application/json" } : {}), ...(op.idempotent ? { "idempotency-key": idem } : {}) },
        body: op.method === "POST" ? JSON.stringify(parsed) : undefined,
      });
      const text = await r.text();
      let json: unknown = text; try { json = JSON.parse(text); } catch { /* plain text body */ }
      const keep = ["content-type", "x-request-id", "idempotent-replayed", "retry-after"];
      setRes({ status: r.status, ms: Math.round(performance.now() - started), headers: [...r.headers.entries()].filter(([k]) => keep.includes(k)), body: json });
    } catch { setErr("The request didn't reach the API. Check your connection."); }
    finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="pg-h" className="rounded-md border border-line bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div><h2 id="pg-h" className="text-[14px] font-medium">API playground</h2><p className="text-xs text-faint">Real requests against your {env === "TEST" ? "test" : "live"} data, signed with your session instead of a key.</p></div>
        <Badge tone={env === "TEST" ? "warn" : "ok"}>{env}</Badge>
      </header>
      <div className="grid gap-px bg-line lg:grid-cols-2">
        <div className="grid content-start gap-4 bg-surface p-4">
          <Field label="Operation" htmlFor="op">
            <Select id="op" value={opId} onChange={(e) => pick(e.target.value)}>{OPS.map((o) => <option key={o.id} value={o.id}>{o.method} {o.path} · {o.label}</option>)}</Select>
          </Field>
          {op.path.includes("{id}") && <Field label="Payment id" htmlFor="pid"><Input id="pid" value={pathId} onChange={(e) => setPathId(e.target.value.trim())} className="font-mono" /></Field>}
          {op.method === "GET" && op.params !== undefined && <Field label="Query" htmlFor="qs"><Input id="qs" value={params} onChange={(e) => setParams(e.target.value)} className="font-mono" /></Field>}
          {op.method === "POST" && <Field label="Body" htmlFor="body"><Textarea id="body" rows={7} value={body} onChange={(e) => setBody(e.target.value)} className="font-mono text-[12px]" spellCheck={false} /></Field>}
          {op.idempotent && (
            <Field label="Idempotency-Key" htmlFor="idem" hint="Send twice with the same key: the second response is a replay, not a second charge.">
              <div className="flex gap-2"><Input id="idem" value={idem} onChange={(e) => setIdem(e.target.value)} className="font-mono text-[12px]" /><Button size="sm" variant="ghost" onClick={() => setIdem(idempotencyKey())}>New</Button></div>
            </Field>
          )}
          <div className="relative">
            <div className="mb-1 text-xs text-faint">The same request with curl</div>
            <pre className="overflow-x-auto rounded-sm border border-line bg-bg/70 p-3 pr-12 font-mono text-[11px] leading-relaxed text-muted">{curl}</pre>
            <CopyButton value={curl} className="absolute right-1.5 top-6" />
          </div>
          {writeInLive ? <p className="rounded-sm border border-warn/30 bg-warn-soft px-3 py-2 text-[13px] text-warn">Switch to TEST to send writes from the playground. Live writes move real money.</p>
            : !allowed ? <p className="text-[13px] text-muted">Your role doesn&apos;t have {op.permission}.</p>
            : <Button variant="primary" loading={busy} onClick={send}>Send request</Button>}
        </div>
        <div className="min-w-0 bg-surface p-4">
          {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
          {!res && !err && <p className="text-[13px] text-faint">The response appears here with its status, timing and headers.</p>}
          {res && (
            <div className="grid gap-3" aria-live="polite">
              <div className="flex items-center gap-3 text-[13px]">
                <span className={cn("rounded-[4px] px-1.5 py-0.5 font-mono text-[12px]", res.status < 300 ? "bg-ok-soft text-ok" : res.status < 500 ? "bg-warn-soft text-warn" : "bg-bad-soft text-bad")}>{res.status}</span>
                <span className="text-faint tnum">{res.ms} ms</span>
              </div>
              <dl className="grid gap-1 font-mono text-[11.5px]">{res.headers.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-faint">{k}:</dt><dd className="truncate text-muted">{v}</dd></div>)}</dl>
              <Json value={res.body} maxHeight={420} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default function DevelopersPage() {
  const canDev = useCan("developer:read");
  const keys = useApi<{ revokedAt: string | null }[]>(canDev ? "/developer/keys" : null);
  const hooks = useApi<unknown[], { deliveries_7d: number; success_rate_7d: number }>(canDev ? "/developer/webhooks" : null);
  const env = useEnvironment((s) => s.environment);
  const active = keys.data?.filter((k) => !k.revokedAt).length;
  return (
    <>
      <PageHeader title="Developers" description="Everything for building on RazorFlow: the API reference, a live playground, keys and webhook deliveries." />
      <div className="mb-4 grid gap-3 md:grid-cols-3">
        {[
          { href: "/dashboard/developers/docs", title: "API reference", body: "Authentication, idempotency, errors, every endpoint, and how to verify webhooks.", stat: "REST · JSON · paise" },
          { href: "/dashboard/developers/keys", title: "API keys", body: `Secret keys for your ${env.toLowerCase()} environment. Shown once, stored as a digest.`, stat: canDev ? (active === undefined ? "…" : `${active} active`) : "Needs the Developer role" },
          { href: "/dashboard/developers/webhooks", title: "Webhooks", body: "Every delivery with its request, response and retries. Replay any event.", stat: canDev ? (hooks.meta ? `${hooks.meta.deliveries_7d} deliveries · ${pct(hooks.meta.success_rate_7d)} ok, 7 days` : "…") : "Needs the Developer role" },
        ].map((c) => (
          <Link key={c.href} href={c.href} className="group rounded-md border border-line bg-surface p-4 transition-colors hover:border-line-strong">
            <div className="flex items-center justify-between"><h2 className="text-[14px] font-medium group-hover:text-accent">{c.title}</h2><Icon name="chevron" size={14} className="text-faint" /></div>
            <p className="mt-1.5 text-[13px] text-muted">{c.body}</p>
            <p className="mt-3 text-xs text-faint">{c.stat}</p>
          </Link>
        ))}
      </div>
      <Playground />
      <Panel title="SDK-free by design" className="mt-4">
        <p className="max-w-[70ch] text-[13px] text-muted">The API is small enough to call with fetch. Every create is idempotent, every error has a request id, and every webhook is signed. The <Link href="/dashboard/developers/docs#webhooks" className="text-accent hover:underline">verification snippet</Link> is twelve lines.</p>
      </Panel>
    </>
  );
}
