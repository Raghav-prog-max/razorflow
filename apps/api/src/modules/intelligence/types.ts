/** What a Flow answer is made of. The console renders each block type natively. */
export type Format = "inr" | "pct" | "int" | "ms" | "text";

export type Block =
  | { type: "text"; text: string }
  | { type: "metrics"; items: { label: string; value: number; format: Format; delta?: number | null; good?: "up" | "down" }[] }
  | {
      type: "chart";
      kind: "bar" | "line" | "area";
      title: string;
      x: string[];
      series: { name: string; values: number[] }[];
      format: Format;
      band?: { lo: number[]; hi: number[] };
    }
  | { type: "table"; title: string; columns: { key: string; label: string; format: Format }[]; rows: Record<string, string | number | null>[] }
  | {
      type: "payments";
      title: string;
      rows: { id: string; amount: number; status: string; method: string; customer: string; at: string; score?: number; note?: string }[];
    }
  | { type: "evidence"; model: string; detail: string };

export interface Answer {
  intent: Intent;
  title: string;
  blocks: Block[];
  references: string[];
  followups: Intent[];
  actions: { label: string; href: string }[];
}

export const INTENTS = {
  failures_today: "Why did payment failures increase today?",
  highest_risk: "Show me my highest-risk transactions.",
  best_method: "Which payment method performs best?",
  revenue_drop: "Why did revenue drop yesterday?",
  forecast: "Predict next month's payment volume.",
  unusual_patterns: "Find unusual transaction patterns.",
  summary_today: "Summarize today's business performance.",
  customer_segments: "Who are my best customers?",
} as const;
export type Intent = keyof typeof INTENTS;

export type Step = (label: string) => void;
