/** Response shapes of the RazorFlow API (money in paise, times ISO-8601). */

export type Range = "24h" | "7d" | "30d" | "90d" | "1y";
export type Method = "UPI" | "CARD" | "NETBANKING" | "WALLET";

export interface Kpis {
  volume: number; payments: number; success_rate: number; failure_rate: number; net_settlements: number; fees: number;
  average_transaction: number; latency_p50: number; latency_p95: number; customers: number; refund_rate: number; refunds: number;
  chargebacks: number; chargeback_rate: number; conversion_rate: number;
}
export interface Point { t: string; volume: number; captured: number; failed: number }
export interface MethodRow { method: Method; volume: number; payments: number; success_rate: number; latency_p50: number; previous?: Omit<MethodRow, "previous"> }

export interface Overview {
  range: Range; bucket: "hour" | "day" | "week" | "month";
  current: Kpis; previous: Kpis; series: Point[]; previous_series: Point[]; methods: MethodRow[];
  geography: { state: string; volume: number; payments: number }[];
  settlements: { id: string; at: string; amount: number; payments: number }[];
  pending_settlement: { amount: number; payments: number };
}

export interface Deep extends Omit<Overview, "geography" | "settlements" | "pending_settlement"> {
  failure_reasons: { reason: string; method: Method; count: number }[];
  hourly: { hour: number; method: Method; success_rate: number; payments: number }[];
  distribution: { bucket: string; payments: number; volume: number }[];
  cohorts: { cohort: string; size: number; retention: number[] }[];
}

export interface PaymentRow {
  id: string; amount: number; currency: string; status: string; methodType: Method; bank: string | null; createdAt: string;
  latencyMs: number | null; description: string | null; failureReason: string | null; city: string | null; orderId: string | null;
  customer: { id: string; name: string; email: string } | null;
  risk: { score: number; level: string; decision: string } | null;
}

export interface Page<T> { data: T[]; meta: { next_cursor: string | null; total?: number } }

export interface Insight {
  id: string; severity: "INFO" | "SUCCESS" | "WARNING" | "CRITICAL"; title: string; detail: string; source: string; intent?: string; href?: string;
}
