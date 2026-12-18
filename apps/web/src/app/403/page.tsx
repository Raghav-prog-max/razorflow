import type { Metadata } from "next";
import Link from "next/link";
import { ErrorScreen, primary, secondary } from "@/components/errors/screen";

export const metadata: Metadata = { title: "Not allowed" };

export default function Forbidden() {
  return (
    <ErrorScreen code="403" title="Your role can't do this"
      body="Access in RazorFlow follows your role. Developers, for example, can create payments in TEST but not move live money. An Owner or Admin can change your role."
      actions={<><Link href="/dashboard/settings" className={primary}>See your permissions</Link><Link href="/dashboard" className={secondary}>Back to the dashboard</Link></>} />
  );
}
