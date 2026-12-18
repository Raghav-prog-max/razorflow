"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Json } from "@/components/app/json";
import { useCan } from "@/components/app/session";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, Mono, Panel, Segmented } from "@/components/ui/primitives";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { useList } from "@/hooks/use-list";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, dateTime, int, pct } from "@/lib/format";
import { toast } from "@/stores/ui";

interface Endpoint { id: string; url: string; events: string[]; enabled: boolean; signing_secret: string; createdAt: string }
interface Attempt { id: string; attempt: number; httpStatus: number; latencyMs: number; response: string; createdAt: string }
interface EventRow { id: string; type: string; createdAt: string; endpoint: { url: string }; http_status: number | null; response_ms: number | null; retries: number; delivered: boolean }
interface EventDetail { id: string; type: string; createdAt: string; payload: unknown; attempts: Attempt[]; endpoint: { url: string }; request_headers: Record<string, string> }

const ok = (s: number) => s >= 200 && s < 300;

function Inspector({ id, onReplayed }: { id: string; onReplayed: () => void }) {
  const { data, error, loading, reload } = useApi<EventDetail>(`/developer/webhooks/events/${id}`);
  const canWrite = useCan("developer:write");
  const [tab, setTab] = useState<"request" | "response">("request");
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorState error={error} retry={reload} />;
  if (loading || !data) return <div className="grid gap-3 p-4"><div className="skeleton h-6 w-48" /><div className="skeleton h-64" /></div>;
  const last = data.attempts[data.attempts.length - 1];

  async function replay() {
    setBusy(true);
    try {
      const r = await api<Attempt>(`/developer/webhooks/events/${id}/replay`, { body: {} });
      toast({ tone: "ok", title: "Event replayed", detail: `Attempt ${r.data.attempt} got ${r.data.httpStatus} in ${r.data.latencyMs} ms` });
      await reload(); onReplayed();
    } catch (e) { toast({ tone: "bad", title: "Replay failed", detail: (e as ApiError).message }); }
    finally { setBusy(false); }
  }

  return (
    <div className="grid gap-4 p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2"><Mono className="text-[13px] text-fg">{data.type}</Mono>{data.attempts.some((a) => ok(a.httpStatus)) ? <Badge tone="ok">Delivered</Badge> : <Badge tone="bad">Failing</Badge>}</div>
          <div className="mt-1 truncate text-xs text-faint"><Mono>{data.id}</Mono> · {dateTime(data.createdAt)} · POST {data.endpoint.url}</div>
        </div>
        {canWrite && <Button size="sm" loading={busy} onClick={replay}>Replay event</Button>}
      </header>
      <section aria-label="Delivery attempts">
        <h3 className="mb-2 text-[13px] font-medium">Attempts</h3>
        <ol className="grid gap-1.5">
          {data.attempts.map((a) => (
            <li key={a.id} className="flex items-center gap-3 text-[13px]">
              <span className={cn("w-12 rounded-[4px] py-0.5 text-center font-mono text-[11.5px]", ok(a.httpStatus) ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>{a.httpStatus}</span>
              <span className="text-muted">Attempt {a.attempt}</span>
              <span className="text-faint tnum">{a.latencyMs} ms</span>
              <span className="ml-auto text-xs text-faint">{dateTime(a.createdAt)}</span>
            </li>
          ))}
        </ol>
      </section>
      <div>
        <Segmented label="Inspector" value={tab} onChange={setTab} options={[{ value: "request", label: "Request we sent" }, { value: "response", label: "Your response" }]} />
        <div className="mt-3 grid gap-3">
          {tab === "request" ? (
            <>
              <dl className="grid gap-1 rounded-sm border border-line bg-bg/70 p-3 font-mono text-[11.5px]">
                {Object.entries(data.request_headers).map(([k, v]) => <div key={k} className="flex gap-2"><dt className="shrink-0 text-faint">{k}:</dt><dd className="break-all text-muted">{v}</dd></div>)}
              </dl>
              <Json value={data.payload} maxHeight={380} />
              <p className="text-xs text-faint">Check X-RazorFlow-Signature against the raw body before trusting it. <Link href="/dashboard/developers/docs#webhooks" className="text-accent hover:underline">How to verify</Link></p>
            </>
          ) : last ? (
            <>
              <div className="text-[13px] text-muted">HTTP {last.httpStatus} after {last.latencyMs} ms</div>
              <Json value={(() => { try { return JSON.parse(last.response); } catch { return last.response || "(empty body)"; } })()} maxHeight={260} />
            </>
          ) : <p className="text-[13px] text-muted">No attempts yet.</p>}
        </div>
      </div>
    </div>
  );
}

function WebhooksView() {
  const params = useSearchParams(); const router = useRouter(); const path = usePathname();
  const selected = params.get("event");
  const [outcome, setOutcome] = useState("");
  const endpoints = useApi<Endpoint[], { deliveries_7d: number; success_rate_7d: number }>("/developer/webhooks");
  const events = useList<EventRow>(`/developer/webhooks/events?limit=25${outcome ? `&outcome=${outcome}` : ""}`);
  const select = (id: string | null) => router.replace(id ? `${path}?event=${id}` : path, { scroll: false });

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-xs text-faint"><Link href="/dashboard/developers" className="hover:text-fg">Developers</Link> / <span className="text-muted">Webhooks</span></nav>
      <PageHeader title="Webhooks" description={endpoints.meta ? `${int(endpoints.meta.deliveries_7d)} deliveries in 7 days, ${pct(endpoints.meta.success_rate_7d)} answered with a 2xx on the first try or a retry.` : "Events we send to your servers, and what they said back."} />
      <Panel title="Endpoints" className="mb-4" bodyClassName="p-0">
        {endpoints.error ? <ErrorState error={endpoints.error} retry={endpoints.reload} /> : !endpoints.data ? <TableSkeleton rows={2} cols={3} /> : (
          <ul className="divide-y divide-line">
            {endpoints.data.map((e) => (
              <li key={e.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
                <div className="min-w-0"><Mono className="block truncate text-[12.5px] text-fg">{e.url}</Mono><div className="mt-1 flex flex-wrap gap-1">{e.events.map((t) => <Badge key={t}>{t}</Badge>)}</div></div>
                <div className="text-xs text-faint sm:text-right"><div>Signing secret <Mono>{e.signing_secret}</Mono></div><div>{e.enabled ? "Enabled" : "Disabled"} · since {dateTime(e.createdAt)}</div></div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section className="rounded-md border border-line bg-surface" aria-label="Events">
          <div className="border-b border-line p-3">
            <Segmented label="Delivery outcome" value={outcome} onChange={setOutcome} options={[{ value: "", label: "All" }, { value: "delivered", label: "Delivered" }, { value: "retried", label: "Retried" }, { value: "failing", label: "Failing" }]} />
          </div>
          {events.error ? <ErrorState error={events.error} retry={events.reload} /> : events.loading ? <TableSkeleton rows={8} cols={3} /> : events.rows.length === 0 ? <EmptyState title="No events here" body="Deliveries show up here as payments and refunds happen." /> : (
            <ul className="divide-y divide-line">
              {events.rows.map((e) => (
                <li key={e.id}>
                  <button onClick={() => select(e.id)} aria-current={selected === e.id} className={cn("grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-2.5 text-left text-[13px] hover:bg-white/3", selected === e.id && "bg-accent/8")}>
                    <span className={cn("w-11 rounded-[4px] py-0.5 text-center font-mono text-[11px]", e.http_status && ok(e.http_status) ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>{e.http_status ?? "—"}</span>
                    <span className="min-w-0"><Mono className="text-fg">{e.type}</Mono><span className="block truncate text-xs text-faint">{e.id}{e.retries ? ` · ${e.retries} ${e.retries === 1 ? "retry" : "retries"}` : ""}</span></span>
                    <span className="text-xs text-faint">{ago(e.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {events.hasMore && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={events.loadMore} loading={events.loadingMore}>Load more</Button></div>}
        </section>
        <section className="rounded-md border border-line bg-surface xl:sticky xl:top-20 xl:self-start" aria-label="Event inspector">
          {selected ? <Inspector key={selected} id={selected} onReplayed={events.reload} /> : <EmptyState title="Pick an event" body="See the exact request we sent, every attempt, and your server's response. Replay any event to test your handler." />}
        </section>
      </div>
    </>
  );
}

export default function WebhooksPage() {
  return <Suspense><WebhooksView /></Suspense>;
}
