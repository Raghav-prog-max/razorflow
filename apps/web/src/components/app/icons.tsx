import type { SVGProps } from "react";

/** One 16px stroke icon set, drawn for this product rather than pulled from a kit. */
const P: Record<string, string> = {
  overview: "M2 9.5L8 3l6 6.5M4 8v5.5h3V10h2v3.5h3V8",
  transactions: "M2.5 5h9l-2.5-2.5M13.5 11h-9L7 13.5",
  payments: "M1.5 4.5h13v8h-13zM1.5 7h13M4 10.5h3",
  links: "M7 9a2.6 2.6 0 003.7 0l2.2-2.2a2.6 2.6 0 00-3.7-3.7L8.5 3.8M9 7a2.6 2.6 0 00-3.7 0L3.1 9.2a2.6 2.6 0 003.7 3.7l.7-.7",
  invoices: "M3.5 1.5h6l3 3v10h-9zM9.5 1.5v3h3M5.5 8h5M5.5 10.5h5",
  subscriptions: "M13 6.5A5 5 0 003.4 5M3 9.5A5 5 0 0012.6 11M3 2.5V5h2.5M13 13.5V11h-2.5",
  payouts: "M8 13.5v-9M4.5 8L8 4.5 11.5 8M2.5 1.5h11",
  customers: "M8 7.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM3 14c0-2.8 2.2-4.5 5-4.5s5 1.7 5 4.5",
  risk: "M8 1.5l5.5 2v4.2c0 3.3-2.3 5.8-5.5 6.8-3.2-1-5.5-3.5-5.5-6.8V3.5zM8 5v3.5M8 10.5v.5",
  analytics: "M2 14V2M2 14h12.5M5 11V8M8 11V5M11 11V7",
  flow: "M2 12c2.5 0 3-8 6-8s3.5 8 6 8M2 8h1.5M12.5 8H14",
  developers: "M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5M9 3l-2 10",
  keys: "M10 6.5a3.5 3.5 0 11-1-2.5M7.3 8.7L2 14M4 12l1.5 1.5M5.5 10.5L7 12",
  webhooks: "M5.5 9.5L3.5 13M8 5l2-3.5M8 5a2 2 0 11.01 0M10.5 11h4M3.5 13a2 2 0 110 .01M12.5 11a2 2 0 11.01 0",
  settings: "M8 10a2 2 0 100-4 2 2 0 000 4zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4",
  security: "M4 7V5a4 4 0 018 0v2M3 7h10v7H3zM8 10v1.5",
  search: "M7 12a5 5 0 100-10 5 5 0 000 10zM10.6 10.6L14 14",
  bell: "M4 11V7a4 4 0 018 0v4l1.5 1.5h-11zM6.5 14h3",
  more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  plus: "M8 3v10M3 8h10",
  chevron: "M6 4l4 4-4 4",
  external: "M9 2.5h4.5V7M13.5 2.5L7 9M11.5 9.5v4h-9v-9h4",
  logout: "M10 11l3-3-3-3M13 8H6M7 2.5H2.5v11H7",
  filter: "M2 3.5h12M4.5 8h7M7 12.5h2",
  download: "M8 2v8.5M4.5 7L8 10.5 11.5 7M2.5 13.5h11",
  refresh: "M13.5 8A5.5 5.5 0 113 5M3 2v3h3",
  close: "M3.5 3.5l9 9M12.5 3.5l-9 9",
  check: "M3 8.5l3 3 7-7",
  copy: "M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3",
  qr: "M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9.5 9.5h1.5v1.5H9.5zM12 12h2v2h-2zM12 9h2M9 12.5v1.5",
  menu: "M2 4.5h12M2 8h12M2 11.5h12",
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 16, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden {...rest}>
      <path d={P[name]} />
    </svg>
  );
}
