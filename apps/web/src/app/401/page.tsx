import type { Metadata } from "next";
import Link from "next/link";
import { ErrorScreen, primary, secondary } from "@/components/errors/screen";

export const metadata: Metadata = { title: "Signed out" };

export default async function Unauthorized({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // Only same-site paths: never bounce sign-in to another origin.
  const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  return (
    <ErrorScreen code="401" title="You're signed out"
      body="Your session ended, either because it expired after eight hours or because it was ended from Settings on another device. Sign in again to carry on."
      actions={<><Link href={`/login?next=${encodeURIComponent(safe)}`} className={primary}>Sign in again</Link><Link href="/demo" className={secondary}>Explore the demo</Link></>} />
  );
}
