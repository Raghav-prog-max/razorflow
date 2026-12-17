import type { Metadata } from "next";
import { SessionProvider } from "@/components/app/session";
import { AppShell } from "@/components/app/shell";

export const metadata: Metadata = { title: { default: "Dashboard", template: "%s · RazorFlow" }, robots: { index: false } };

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
