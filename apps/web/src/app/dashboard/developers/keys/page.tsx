"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/app/icons";
import { useCan } from "@/components/app/session";
import { PageHeader } from "@/components/app/shell";
import { Dialog } from "@/components/ui/dialog";
import { Badge, Button, CopyButton, Field, Input, Mono } from "@/components/ui/primitives";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { api, type ApiError } from "@/lib/api";
import { ago, date } from "@/lib/format";
import { useEnvironment } from "@/stores/environment";
import { toast } from "@/stores/ui";

interface Key { id: string; name: string; masked: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }

/** Creates a key and shows its secret exactly once. Closing the dialog forgets it. */
function CreateKey({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const env = useEnvironment((s) => s.environment);
  const [name, setName] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => { setSecret(null); setName(""); setSaved(false); setError(null); onClose(); };

  async function create() {
    if (name.trim().length < 2) { setError("Name the key after what uses it, like “Storefront backend”."); return; }
    setBusy(true); setError(null);
    try {
      const r = await api<{ secret: string }>("/developer/keys", { body: { name: name.trim() } });
      setSecret(r.data.secret); onCreated();
    } catch (e) { setError((e as ApiError).message); }
    finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onClose={secret && !saved ? () => toast({ tone: "info", title: "Copy the key first", detail: "Tick the box once it's stored. It can't be shown again." }) : close}
      title={secret ? "Copy your secret key" : `New ${env.toLowerCase()} key`}
      description={secret ? "This is the only time it will be shown. We keep a one-way digest, not the key." : `Keys created here work only in ${env}.`}
      footer={secret ? <Button variant="primary" disabled={!saved} onClick={close}>Done</Button> : <><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" loading={busy} onClick={create}>Create key</Button></>}>
      {secret ? (
        <div className="grid gap-4">
          <div className="flex items-center gap-2 rounded-sm border border-warn/30 bg-warn-soft p-3">
            <code className="min-w-0 flex-1 break-all font-mono text-[12.5px] text-fg">{secret}</code>
            <CopyButton value={secret} />
          </div>
          <label className="flex items-center gap-2 text-[13px] text-muted"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="accent-[#8b93ff]" />I&apos;ve stored this key in a secrets manager</label>
          <p className="text-xs text-faint">Never put it in browser code or a repository. If it leaks, revoke it here: requests with it fail immediately.</p>
        </div>
      ) : (
        <Field label="Name" htmlFor="kname" error={error ?? undefined}><Input id="kname" autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} placeholder="Storefront backend" /></Field>
      )}
    </Dialog>
  );
}

export default function KeysPage() {
  const env = useEnvironment((s) => s.environment);
  const canWrite = useCan("developer:write");
  const { data, error, loading, reload } = useApi<Key[]>("/developer/keys");
  const [open, setOpen] = useState(false);
  const [revoking, setRevoking] = useState<Key | null>(null);
  const [busy, setBusy] = useState(false);

  async function revoke() {
    if (!revoking) return;
    setBusy(true);
    try {
      await api(`/developer/keys/${revoking.id}/revoke`, { body: {} });
      toast({ tone: "ok", title: "Key revoked", detail: `${revoking.name} (${revoking.masked}) stops working now.` });
      setRevoking(null); await reload();
    } catch (e) { toast({ tone: "bad", title: "Couldn't revoke", detail: (e as ApiError).message }); }
    finally { setBusy(false); }
  }

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-xs text-faint"><Link href="/dashboard/developers" className="hover:text-fg">Developers</Link> / <span className="text-muted">API keys</span></nav>
      <PageHeader title="API keys" description={`Secret keys for ${env}. Switch environment in the top bar to manage the other set.`}
        actions={canWrite && <Button variant="primary" icon={<Icon name="plus" size={14} />} onClick={() => setOpen(true)}>Create key</Button>} />
      <section className="rounded-md border border-line bg-surface">
        {error ? <ErrorState error={error} retry={reload} /> : loading && !data ? <TableSkeleton rows={3} cols={4} /> : !data?.length ? (
          <EmptyState title={`No ${env.toLowerCase()} keys yet`} body="Create a key to call the API from your server." />
        ) : (
          <ul className="divide-y divide-line">
            {data.map((k) => (
              <li key={k.id} className="grid grid-cols-[1fr_auto] items-center gap-4 px-4 py-3 sm:grid-cols-[1fr_auto_auto_auto]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[13.5px]">{k.name}{k.revokedAt ? <Badge tone="bad">Revoked</Badge> : <Badge tone={env === "LIVE" ? "ok" : "warn"}>{env}</Badge>}</div>
                  <Mono className="text-muted">{k.masked}</Mono>
                </div>
                <span className="hidden text-xs text-faint sm:block">Created {date(k.createdAt)}</span>
                <span className="hidden text-xs text-faint sm:block">{k.revokedAt ? `Revoked ${ago(k.revokedAt)}` : k.lastUsedAt ? `Used ${ago(k.lastUsedAt)}` : "Never used"}</span>
                {!k.revokedAt && canWrite ? <Button size="sm" variant="ghost" onClick={() => setRevoking(k)}>Revoke</Button> : <span />}
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="mt-3 text-xs text-faint">Only the last four characters are kept in readable form. See <Link href="/dashboard/developers/docs#auth" className="text-accent hover:underline">authentication</Link> for what a key can do.</p>
      <CreateKey open={open} onClose={() => setOpen(false)} onCreated={reload} />
      <Dialog open={!!revoking} onClose={() => setRevoking(null)} title={`Revoke ${revoking?.name ?? "key"}?`}
        description={`Requests signed with ${revoking?.masked ?? "this key"} will fail with 401 straight away. This can't be undone.`}
        footer={<><Button variant="ghost" onClick={() => setRevoking(null)}>Keep it</Button><Button variant="danger" loading={busy} onClick={revoke}>Revoke key</Button></>}>
        <p className="text-[13px] text-muted">Create the replacement first and deploy it, then revoke this one.</p>
      </Dialog>
    </>
  );
}
