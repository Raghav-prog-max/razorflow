"use client";

import { CopyButton } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";

/** JSON with quiet syntax colouring; text stays selectable and copyable. */
export function Json({ value, className, maxHeight = 360 }: { value: unknown; className?: string; maxHeight?: number }) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const html = text
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g, (m, str, colon, lit, num) => {
      if (str) return colon ? `<span class="text-accent">${str}</span>${colon}` : `<span class="text-ok/90">${str}</span>`;
      if (lit) return `<span class="text-warn">${lit}</span>`;
      if (num) return `<span class="text-info">${num}</span>`;
      return m;
    });
  return (
    <div className={cn("relative overflow-hidden rounded-sm border border-line bg-bg/70", className)}>
      <CopyButton value={text} className="absolute right-1.5 top-1.5 bg-bg/80" />
      <pre className="overflow-auto p-3 pr-14 font-mono text-[11.5px] leading-relaxed text-muted" style={{ maxHeight }}>
        <code dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  );
}
