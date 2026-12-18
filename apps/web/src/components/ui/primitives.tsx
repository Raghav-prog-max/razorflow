"use client";

import { forwardRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/* ---------------------------------------------------------------- Button */

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const VARIANT: Record<Variant, string> = {
  primary: "bg-fg text-bg hover:bg-white active:bg-[#d8dbe2] disabled:bg-fg/40",
  secondary: "border border-line-strong bg-raised text-fg hover:bg-overlay hover:border-white/20",
  ghost: "text-muted hover:text-fg hover:bg-white/5",
  danger: "border border-bad/30 bg-bad-soft text-bad hover:bg-bad/20",
};
const SIZE: Record<Size, string> = { sm: "h-7 px-2.5 text-xs gap-1.5", md: "h-8.5 px-3.5 text-[13px] gap-2", lg: "h-11 px-5 text-sm gap-2" };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, icon, className, children, disabled, ...rest }, ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center rounded-sm font-medium whitespace-nowrap transition-[background,border,color,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60",
        VARIANT[variant], SIZE[size], className,
      )}
      {...rest}
    >
      {loading ? <Spinner /> : icon}
      {children}
    </button>
  );
});

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cn("size-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent", className)} />;
}

/* ---------------------------------------------------------------- Fields */

const fieldBase =
  "w-full rounded-sm border border-line-strong bg-surface px-3 text-[13px] text-fg placeholder:text-faint transition-[border,box-shadow] duration-150 hover:border-white/20 focus:border-accent focus:outline-none focus:ring-3 focus:ring-accent/15 aria-[invalid=true]:border-bad/60 disabled:opacity-50";

export const Input = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> & { leading?: ReactNode }>(function Input({ className, leading, ...rest }, ref) {
  if (!leading) return <input ref={ref} className={cn(fieldBase, "h-9", className)} {...rest} />;
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-faint">{leading}</span>
      <input ref={ref} className={cn(fieldBase, "h-9 pl-8", className)} {...rest} />
    </div>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(fieldBase, "min-h-20 py-2", className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cn(fieldBase, "h-9 appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2210%22 height=%226%22><path d=%22M1 1l4 4 4-4%22 stroke=%22%239aa1ad%22 fill=%22none%22 stroke-width=%221.4%22/></svg>')] bg-[right_12px_center] bg-no-repeat pr-8", className)} {...rest}>
      {children}
    </select>
  );
});

export function Field({ label, hint, error, children, htmlFor, className }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">{label}</label>
      {children}
      {error ? <p role="alert" className="text-xs text-bad">{error}</p> : hint ? <p className="text-xs text-faint">{hint}</p> : null}
    </div>
  );
}

/* ---------------------------------------------------------------- Panel */

export function Panel({ title, actions, children, className, bodyClassName, description }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn("min-w-0 rounded-md border border-line bg-surface", className)}>
      {(title || actions) && (
        <header className="flex min-h-11 items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <div className="min-w-0">
            {title && <h2 className="truncate text-[13px] font-medium text-fg">{title}</h2>}
            {description && <p className="truncate text-xs text-faint">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

/* ---------------------------------------------------------------- Status */

export type Tone = "ok" | "warn" | "bad" | "info" | "accent" | "neutral";
const TONE: Record<Tone, string> = {
  ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", info: "bg-info-soft text-info",
  accent: "bg-accent-soft text-accent", neutral: "bg-white/6 text-muted",
};
const DOT: Record<Tone, string> = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", info: "bg-info", accent: "bg-accent", neutral: "bg-faint" };

export function Badge({ tone = "neutral", children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 items-center gap-1.5 rounded-[5px] px-1.5 text-[11px] font-medium whitespace-nowrap", TONE[tone], className)}>
      {dot && <span className={cn("size-1.5 rounded-full", DOT[tone])} />}
      {children}
    </span>
  );
}

const STATUS_TONE: Record<string, Tone> = {
  CAPTURED: "ok", PAID: "ok", PROCESSED: "ok", ACTIVE: "ok", SETTLED: "ok", APPROVE: "ok", LOW: "ok",
  AUTHORIZED: "info", SENT: "info", VIEWED: "info", PROCESSING: "info", QUEUED: "neutral", CREATED: "neutral", DRAFT: "neutral",
  PARTIALLY_PAID: "warn", PAST_DUE: "warn", REVIEW: "warn", MEDIUM: "warn", PENDING: "warn", REFUNDED: "accent",
  FAILED: "bad", OVERDUE: "bad", BLOCK: "bad", HIGH: "bad", EXPIRED: "neutral", CANCELLED: "neutral",
};
export const statusTone = (s: string): Tone => STATUS_TONE[s] ?? "neutral";

export function Status({ value }: { value: string }) {
  const label = value === "PARTIALLY_PAID" ? "Partially paid" : value === "PAST_DUE" ? "Past due" : value.charAt(0) + value.slice(1).toLowerCase();
  return <Badge tone={statusTone(value)} dot>{label}</Badge>;
}

/* ---------------------------------------------------------------- Misc */

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("font-mono text-[12px] tracking-tight", className)}>{children}</span>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-line-strong bg-raised px-1 font-mono text-[10px] text-muted">{children}</kbd>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton h-4", className)} />;
}

export function CopyButton({ value, label = "Copy", className }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
      className={cn("inline-flex h-6 items-center gap-1 rounded-[5px] px-1.5 text-[11px] text-muted transition-colors hover:bg-white/6 hover:text-fg", className)}
      aria-label={done ? "Copied" : `${label}: ${value}`}
    >
      {done ? "Copied" : label}
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label, className }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex h-8 items-center rounded-sm border border-line bg-surface p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn("h-full rounded-[4px] px-2.5 text-xs font-medium transition-colors", o.value === value ? "bg-raised text-fg shadow-[0_0_0_1px_rgb(255_255_255/0.08)]" : "text-faint hover:text-muted")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
