"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiError, api } from "@/lib/api";
import { Button, Field, Input } from "@/components/ui/primitives";

type Errors = Record<string, string>;

function useSubmit() {
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  async function run(fn: () => Promise<void>) {
    setPending(true);
    setErrors({});
    setFormError(null);
    try {
      await fn();
    } catch (err) {
      const e = err as ApiError;
      if (e.details?.length) setErrors(Object.fromEntries(e.details.map((d) => [d.field.replace(/^body\./, ""), d.message])));
      else setFormError(e.message);
      setPending(false);
    }
  }
  return { pending, errors, formError, run };
}

/** Only same-site paths are allowed as a post-login destination. */
function safeNext(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <div role="alert" className="rounded-sm border border-bad/30 bg-bad-soft px-3 py-2.5 text-[13px] text-bad">{message}</div>;
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { pending, errors, formError, run } = useSubmit();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      await api("/auth/login", { body: { email: f.get("email"), password: f.get("password") } });
      router.replace(safeNext(params.get("next")));
    });
  };
  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <FormError message={formError} />
      <Field label="Work email" htmlFor="email" error={errors.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required aria-invalid={Boolean(errors.email)} />
      </Field>
      <Field label="Password" htmlFor="password" error={errors.password}>
        <Input id="password" name="password" type="password" autoComplete="current-password" required aria-invalid={Boolean(errors.password)} />
      </Field>
      <div className="-mt-1 text-right"><Link href="/forgot-password" className="text-xs text-muted hover:text-fg">Forgot password?</Link></div>
      <Button type="submit" variant="primary" size="lg" loading={pending}>Sign in</Button>
      <div className="relative my-2 text-center text-xs text-faint before:absolute before:inset-x-0 before:top-1/2 before:h-px before:bg-line"><span className="relative bg-bg px-3">or</span></div>
      <Link href="/demo" className="inline-flex h-11 items-center justify-center rounded-sm border border-line-strong text-sm font-medium hover:bg-white/5">Explore the demo instead</Link>
    </form>
  );
}

export function SignupForm() {
  const router = useRouter();
  const { pending, errors, formError, run } = useSubmit();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      await api("/auth/signup", { body: { name: f.get("name"), company: f.get("company"), email: f.get("email"), password: f.get("password") } });
      router.replace("/dashboard");
    });
  };
  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <FormError message={formError} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name" htmlFor="name" error={errors.name}><Input id="name" name="name" autoComplete="name" required aria-invalid={Boolean(errors.name)} /></Field>
        <Field label="Business name" htmlFor="company" error={errors.company}><Input id="company" name="company" autoComplete="organization" required aria-invalid={Boolean(errors.company)} /></Field>
      </div>
      <Field label="Work email" htmlFor="email" error={errors.email}><Input id="email" name="email" type="email" autoComplete="email" required aria-invalid={Boolean(errors.email)} /></Field>
      <Field label="Password" htmlFor="password" error={errors.password} hint="At least 10 characters. A passphrase works well.">
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required aria-invalid={Boolean(errors.password)} />
      </Field>
      <Button type="submit" variant="primary" size="lg" loading={pending}>Create account</Button>
      <p className="text-xs text-faint">You'll start in test mode with an empty account. Nothing you do here moves real money.</p>
    </form>
  );
}

export function ForgotForm() {
  const { pending, errors, formError, run } = useSubmit();
  const [sent, setSent] = useState<string | null>(null);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      const res = await api<{ message: string }>("/auth/forgot-password", { body: { email: f.get("email") } });
      setSent(res.data.message);
    });
  };
  if (sent) return <div role="status" className="rounded-sm border border-ok/30 bg-ok-soft px-4 py-3 text-[13px] text-ok">{sent} The link works for 30 minutes.</div>;
  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <FormError message={formError} />
      <Field label="Work email" htmlFor="email" error={errors.email}><Input id="email" name="email" type="email" autoComplete="email" required /></Field>
      <Button type="submit" variant="primary" size="lg" loading={pending}>Send reset link</Button>
    </form>
  );
}

export function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const { pending, errors, formError, run } = useSubmit();
  const [done, setDone] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("confirm")) {
      void run(async () => { throw new ApiError(400, "MISMATCH", "The two passwords don't match."); });
      return;
    }
    void run(async () => {
      await api("/auth/reset-password", { body: { token, password: f.get("password") } });
      setDone(true);
      setTimeout(() => router.replace("/login"), 1500);
    });
  };
  if (!token) return <FormError message="This reset link is incomplete. Request a new one from the sign-in page." />;
  if (done) return <div role="status" className="rounded-sm border border-ok/30 bg-ok-soft px-4 py-3 text-[13px] text-ok">Password changed. Every other session has been signed out. Taking you to sign in…</div>;
  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <FormError message={formError} />
      <Field label="New password" htmlFor="password" error={errors.password} hint="At least 10 characters.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required />
      </Field>
      <Field label="Confirm new password" htmlFor="confirm"><Input id="confirm" name="confirm" type="password" autoComplete="new-password" required /></Field>
      <Button type="submit" variant="primary" size="lg" loading={pending}>Change password</Button>
    </form>
  );
}
