"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ErrorScreen, primary, secondary } from "@/components/errors/screen";

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <ErrorScreen code="500" title="This page broke"
      body="Something failed while showing this page. Your data is safe: payments are processed by the API, not this screen. Try again, and if it keeps happening, send us the reference below."
      actions={<><button onClick={reset} className={primary}>Try again</button><Link href="/dashboard" className={secondary}>Go to the dashboard</Link></>}
      detail={error.digest ? <>Reference <span className="font-mono">{error.digest}</span></> : undefined} />
  );
}
