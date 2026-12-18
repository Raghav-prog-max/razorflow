"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/primitives";
import { useDebounced } from "@/hooks/misc";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useEnvironment } from "@/stores/environment";

export interface PickedCustomer { id: string; name: string; email: string; city?: string | null; state?: string | null }

/** Type-ahead customer search with keyboard selection. */
export function CustomerPicker({ id = "customer", value, onChange, error, optional }: { id?: string; value: PickedCustomer | null; onChange: (c: PickedCustomer | null) => void; error?: string; optional?: boolean }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PickedCustomer[]>([]);
  const [active, setActive] = useState(0);
  const debounced = useDebounced(q, 200);
  const environment = useEnvironment((s) => s.environment);
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    api<PickedCustomer[]>(`/customers?limit=8${debounced ? `&q=${encodeURIComponent(debounced)}` : ""}`, { signal: ctrl.signal, environment })
      .then((r) => { setItems(r.data); setActive(0); })
      .catch(() => {});
    return () => ctrl.abort();
  }, [debounced, open, environment]);

  if (value) {
    return (
      <div className="flex h-9 items-center justify-between gap-2 rounded-sm border border-line-strong bg-surface px-3 text-[13px]">
        <span className="truncate">{value.name} <span className="text-faint">{value.email}</span></span>
        <button type="button" onClick={() => onChange(null)} className="shrink-0 text-xs text-muted hover:text-fg">{optional ? "Remove" : "Change"}</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Input
        id={id} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-invalid={Boolean(error)} autoComplete="off"
        placeholder={optional ? "Anyone with the link (optional)" : "Search by name or email"} value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          if (e.key === "Enter" && items[active]) { e.preventDefault(); onChange(items[active]!); setOpen(false); }
          if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && items.length > 0 && (
        <ul id={`${id}-list`} role="listbox" className="absolute inset-x-0 top-10 z-20 max-h-60 overflow-y-auto rounded-sm border border-line-strong bg-overlay p-1 shadow-pop">
          {items.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === active} onMouseDown={() => { onChange(c); setOpen(false); }} onMouseMove={() => setActive(i)}
              className={cn("cursor-pointer rounded-[4px] px-2.5 py-1.5 text-[13px]", i === active && "bg-white/7")}>
              {c.name} <span className="text-xs text-faint">{c.email}{c.city ? ` · ${c.city}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
