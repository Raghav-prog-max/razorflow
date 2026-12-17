/** Money is integer paise everywhere; these are the only places it becomes text. */

const full = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const whole = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/** ₹2,450 · ₹24,500.50 */
export function inr(paise: number, opts: { decimals?: boolean } = {}): string {
  const rupees = paise / 100;
  return opts.decimals ? full.format(rupees) : whole.format(rupees);
}

/** ₹24.8 Cr · ₹2.4L · ₹12,500 — Indian short scale. */
export function inrShort(paise: number): string {
  const r = paise / 100;
  const abs = Math.abs(r);
  if (abs >= 1e7) return `₹${(r / 1e7).toFixed(abs >= 1e9 ? 0 : 2)} Cr`;
  if (abs >= 1e5) return `₹${(r / 1e5).toFixed(abs >= 1e6 ? 1 : 2)}L`;
  if (abs >= 1e3) return `₹${(r / 1e3).toFixed(1)}K`;
  return whole.format(r);
}

export const int = (n: number) => Math.round(n).toLocaleString("en-IN");
export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
export const ms = (n: number) => `${Math.round(n)}ms`;

export function signedPct(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  return `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(digits)}%`;
}
export function signedPp(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  return `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)} pp`;
}

const IST = { timeZone: "Asia/Kolkata" } as const;
export const dateTime = (d: string | Date) =>
  new Date(d).toLocaleString("en-IN", { ...IST, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
export const date = (d: string | Date) => new Date(d).toLocaleDateString("en-IN", { ...IST, day: "numeric", month: "short", year: "numeric" });
export const time = (d: string | Date) => new Date(d).toLocaleTimeString("en-IN", { ...IST, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export function ago(d: string | Date, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(d).getTime()) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return date(d);
}

export function format(value: number, kind: "inr" | "pct" | "int" | "ms" | "text"): string {
  switch (kind) {
    case "inr": return inrShort(value);
    case "pct": return pct(value, value < 0.1 && value > 0 ? 2 : 1);
    case "ms": return ms(value);
    case "int": return int(value);
    default: return String(value);
  }
}

export const METHOD: Record<string, string> = { UPI: "UPI", CARD: "Card", NETBANKING: "Netbanking", WALLET: "Wallet" };
export const titleCase = (s: string) => s.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Axis label for a series bucket, in IST. */
export function bucketLabel(t: string, bucket: "hour" | "day" | "week" | "month") {
  if (bucket === "hour") return new Date(t).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
  const d = new Date(t.length === 10 ? t + "T00:00:00+05:30" : t);
  if (bucket === "month") return d.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "Asia/Kolkata" });
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

