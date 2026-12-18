"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { CreatePayment } from "@/components/app/create-payment";
import { Icon } from "@/components/app/icons";
import { PaymentsTable } from "@/components/app/payments-table";
import { useCan } from "@/components/app/session";
import { PageHeader } from "@/components/app/shell";
import { Button } from "@/components/ui/primitives";
import { TableSkeleton } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { inrShort, int, pct } from "@/lib/format";
import type { Overview } from "@/lib/types";

function Summary() {
  const { data } = useApi<Overview>("/analytics/overview?range=24h", { refreshMs: 30_000 });
  const items = data ? [
    ["Captured, last 24h", inrShort(data.current.volume)],
    ["Payments", int(data.current.payments)],
    ["Success rate", pct(data.current.success_rate)],
    ["Refunds", inrShort(data.current.refunds)],
  ] : null;
  return (
    <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-4">
      {(items ?? Array.from({ length: 4 }, () => ["", ""])).map(([k, v], i) => (
        <div key={i} className="flex flex-col-reverse bg-surface px-4 py-3">
          <dt className="text-xs text-muted">{k || <span className="skeleton block h-3 w-20" />}</dt>
          <dd className="text-lg font-semibold tnum">{v || <span className="skeleton block h-5 w-16" />}</dd>
        </div>
      ))}
    </dl>
  );
}

function PaymentsView() {
  const canCreate = useCan("payments:write");
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(params.get("new") === "1");
  const [version, setVersion] = useState(0);
  const close = () => {
    setOpen(false);
    if (params.get("new")) router.replace(path, { scroll: false });
  };
  return (
    <>
      <PageHeader
        title="Payments"
        description="Search, filter and inspect any payment. Open one to see its timeline, risk score and the raw API exchange."
        actions={canCreate
          ? <Button variant="primary" icon={<Icon name="plus" size={14} />} onClick={() => setOpen(true)}>Create payment</Button>
          : <span className="text-xs text-faint">Your role can view payments but not create them here.</span>}
      />
      <Summary />
      <PaymentsTable key={version} />
      <CreatePayment open={open} onClose={close} onCreated={() => setVersion((v) => v + 1)} />
    </>
  );
}

export default function PaymentsPage() {
  return <Suspense fallback={<TableSkeleton />}><PaymentsView /></Suspense>;
}
