import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetForm } from "@/components/auth/forms";
import { AuthShell } from "@/components/auth/shell";

export const metadata: Metadata = { title: "Choose a new password" };

export default function Page() {
  return (
    <AuthShell title="Choose a new password" subtitle="Changing it signs you out everywhere else.">
      <Suspense><ResetForm /></Suspense>
    </AuthShell>
  );
}
