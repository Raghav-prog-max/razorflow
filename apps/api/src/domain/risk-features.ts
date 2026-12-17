/**
 * The risk model's inputs, defined once. The API computes them at payment time,
 * the training export writes them to CSV, and the rules scorer reads the same
 * vector — so a model and its fallback can never disagree about what a feature means.
 */

export const FEATURE_NAMES = [
  "amount_log",
  "new_device",
  "device_velocity_1h",
  "geo_mismatch",
  "foreign_ip",
  "night_hour",
  "is_card",
  "is_upi",
  "customer_tenure_days",
  "customer_prior_payments",
  "amount_vs_customer_avg",
] as const;

export type FeatureName = (typeof FEATURE_NAMES)[number];
export type FeatureVector = Record<FeatureName, number>;

/** Human labels for the reasons a reviewer sees. */
export const FEATURE_LABELS: Record<FeatureName, string> = {
  amount_log: "High transaction value",
  new_device: "New device",
  device_velocity_1h: "Unusual transaction velocity",
  geo_mismatch: "Geographic anomaly",
  foreign_ip: "Request from outside India",
  night_hour: "Odd-hours activity",
  is_card: "Card payment",
  is_upi: "UPI payment",
  customer_tenure_days: "New customer",
  customer_prior_payments: "No payment history",
  amount_vs_customer_avg: "Far above this customer's usual spend",
};

export interface FeatureInput {
  amountPaise: number;
  newDevice: boolean;
  deviceVelocity: number;
  city: string;
  ipCity: string;
  ipCountry: string;
  /** Hour of day in IST, 0–23. */
  hourIst: number;
  methodType: "UPI" | "CARD" | "NETBANKING" | "WALLET";
  customerTenureDays: number;
  customerPriorPayments: number;
  /** Mean of this customer's earlier payments, in paise; 0 if none. */
  customerAvgPaise: number;
}

export function buildFeatures(x: FeatureInput): FeatureVector {
  const rupees = x.amountPaise / 100;
  return {
    amount_log: round(Math.log10(Math.max(rupees, 1))),
    new_device: x.newDevice ? 1 : 0,
    device_velocity_1h: x.deviceVelocity,
    geo_mismatch: x.ipCity !== x.city ? 1 : 0,
    foreign_ip: x.ipCountry !== "IN" ? 1 : 0,
    night_hour: x.hourIst >= 0 && x.hourIst < 5 ? 1 : 0,
    is_card: x.methodType === "CARD" ? 1 : 0,
    is_upi: x.methodType === "UPI" ? 1 : 0,
    customer_tenure_days: Math.max(0, Math.min(x.customerTenureDays, 730)),
    customer_prior_payments: Math.min(x.customerPriorPayments, 200),
    amount_vs_customer_avg:
      x.customerAvgPaise > 0 ? round(Math.min(x.amountPaise / x.customerAvgPaise, 50)) : 1,
  };
}

/** IST hour for a UTC instant. */
export function hourIst(at: Date): number {
  return new Date(at.getTime() + 330 * 60_000).getUTCHours();
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
