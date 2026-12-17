import type { Metadata } from "next";
import Link from "next/link";
import { SignupForm } from "@/components/auth/forms";
import { AuthShell } from "@/components/auth/shell";

export const metadata: Metadata = { title: "Create an account" };

export default function Page() {
  return (
    <AuthShell title="Create your account" subtitle="You'll be the owner of a new, empty merchant account." footer={<>Already have one? <Link href="/login" className="text-fg hover:underline">Sign in</Link></>}>
      <SignupForm />
    </AuthShell>
  );
}
