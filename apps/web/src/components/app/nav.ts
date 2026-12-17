import type { IconName } from "./icons";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Hidden from roles without this permission (the API refuses them anyway). */
  permission?: string;
  keywords?: string;
}

export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Money",
    items: [
      { href: "/dashboard", label: "Overview", icon: "overview", keywords: "home kpi dashboard" },
      { href: "/dashboard/transactions", label: "Transactions", icon: "transactions", keywords: "ledger feed live" },
      { href: "/dashboard/payments", label: "Payments", icon: "payments", keywords: "charge capture refund" },
      { href: "/dashboard/links", label: "Payment links", icon: "links", keywords: "qr share url" },
      { href: "/dashboard/invoices", label: "Invoices", icon: "invoices", keywords: "gst billing" },
      { href: "/dashboard/subscriptions", label: "Subscriptions", icon: "subscriptions", keywords: "mrr plans recurring" },
      { href: "/dashboard/payouts", label: "Payouts", icon: "payouts", permission: "payouts:read", keywords: "transfer vendor bank imps neft" },
      { href: "/dashboard/customers", label: "Customers", icon: "customers", keywords: "people buyers" },
    ],
  },
  {
    group: "Intelligence",
    items: [
      { href: "/dashboard/risk", label: "Fraud & risk", icon: "risk", permission: "risk:read", keywords: "fraud chargeback review model" },
      { href: "/dashboard/analytics", label: "Analytics", icon: "analytics", keywords: "gmv cohorts reports" },
      { href: "/dashboard/flow", label: "Flow models", icon: "flow", keywords: "ml insights forecast anomaly ask" },
    ],
  },
  {
    group: "Build",
    items: [
      { href: "/dashboard/developers", label: "Developers", icon: "developers", keywords: "api docs playground" },
      { href: "/dashboard/developers/keys", label: "API keys", icon: "keys", permission: "developer:read", keywords: "secret token" },
      { href: "/dashboard/developers/webhooks", label: "Webhooks", icon: "webhooks", permission: "developer:read", keywords: "events replay deliveries" },
      { href: "/dashboard/settings", label: "Settings", icon: "settings", keywords: "security sessions team 2fa" },
    ],
  },
];

export const MOBILE_TABS: NavItem[] = [
  { href: "/dashboard", label: "Home", icon: "overview" },
  { href: "/dashboard/transactions", label: "Activity", icon: "transactions" },
  { href: "/dashboard/risk", label: "Risk", icon: "risk", permission: "risk:read" },
  { href: "/dashboard/flow", label: "Flow", icon: "flow" },
];

export const ALL_NAV = NAV.flatMap((g) => g.items);
