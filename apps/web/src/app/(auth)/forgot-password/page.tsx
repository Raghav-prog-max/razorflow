import type { Metadata } from "next";
import Link from "next/link";
import { ForgotForm } from "@/components/auth/forms";
import { AuthShell } from "@/components/auth/shell";

export const metadata: Metadata = { title: "Reset your password" };

export default function Page() {
  return (
    <AuthShell title="Reset your password" subtitle="We'll email a link to set a new one." footer={<Link href="/login" className="text-fg hover:underline">Back to sign in</Link>}>
      <ForgotForm />
    </AuthShell>
  );
}
