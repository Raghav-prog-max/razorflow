import { Json } from "./json";

const BASE = "https://api.razorflow.example/v1";

interface Endpoint { method: "GET" | "POST"; path: string; summary: string; permission: string; body?: unknown; response?: unknown; notes?: string[] }
interface Group { id: string; title: string; intro: string; endpoints: Endpoint[] }

const GROUPS: Group[] = [
  {
    id: "payments", title: "Payments", intro: "A payment moves from created to captured or failed. Every payment is scored by the risk model before it reaches the bank.",
    endpoints: [
      {
        method: "POST", path: "/payments", summary: "Create a payment", permission: "payments:write",
        body: { amount: 129900, currency: "INR", customer_id: "cus_4T8JLX", method: "UPI", description: "Order KB-10421", capture: "automatic", metadata: { order_id: "KB-10421" } },
        response: { data: { id: "pay_WRNYZ47BHV", amount: 129900, status: "CAPTURED", methodType: "UPI", risk: { score: 4, level: "LOW", decision: "APPROVE", modelVersion: "gbm-2026.12.17" } } },
        notes: ["Send an Idempotency-Key header. A retry with the same key returns the first response with Idempotent-Replayed: true, and never charges twice.", "Payments the model scores 85 or more are blocked: the payment is created with status FAILED and failureReason naming the score. Nothing reaches the bank."],
      },
      { method: "GET", path: "/payments", summary: "List payments", permission: "payments:read", notes: ["Filters: status, method and risk (comma-separated), q, customer, min, max, from, to.", "Paginate with limit (up to 100) and the cursor from meta.next_cursor."] },
      { method: "GET", path: "/payments/:id", summary: "Retrieve a payment with its timeline, risk explanation, refunds and webhook deliveries", permission: "payments:read" },
      { method: "POST", path: "/payments/:id/capture", summary: "Capture an authorized payment", permission: "payments:write" },
      { method: "POST", path: "/payments/:id/refunds", summary: "Refund all or part of a captured payment", permission: "refunds:write", body: { amount: 50000, reason: "Item returned" } },
    ],
  },
  {
    id: "links", title: "Payment links", intro: "A shareable URL and QR that collects a fixed amount. Links expire after 1 to 90 days.",
    endpoints: [
      { method: "POST", path: "/links", summary: "Create a link", permission: "links:write", body: { amount: 249900, description: "Custom block-print saree", customer_id: "cus_4T8JLX", expires_in_days: 7 } },
      { method: "GET", path: "/links", summary: "List links with their payment counts", permission: "payments:read" },
      { method: "POST", path: "/links/:id/cancel", summary: "Deactivate a link", permission: "links:write" },
    ],
  },
  {
    id: "invoices", title: "Invoices", intro: "GST tax invoices. CGST and SGST are split when the customer is in the merchant's state, otherwise IGST is charged.",
    endpoints: [
      { method: "POST", path: "/invoices", summary: "Create an invoice, optionally sending it", permission: "invoices:write", body: { customer_id: "cus_4T8JLX", items: [{ name: "Handloom bedsheet", hsn: "6304", quantity: 10, unit_price: 185000 }], discount: 0, tax_rate: 18, due_in_days: 30, notes: "", terms: "Net 30", send: true } },
      { method: "POST", path: "/invoices/:id/send", summary: "Email a draft invoice to the customer", permission: "invoices:write" },
    ],
  },
  {
    id: "payouts", title: "Payouts", intro: "Send money from your balance to a bank account or UPI ID.",
    endpoints: [
      {
        method: "POST", path: "/payouts", summary: "Send or schedule a payout", permission: "payouts:write",
        body: { recipient_name: "Jaipur Block Printers", account: { type: "bank", bank: "HDFC", last4: "4821", ifsc: "HDFC0001234" }, amount: 4209200, purpose: "vendor_payment", mode: "IMPS" },
        notes: ["Idempotency-Key is required here.", "RTGS needs ₹2 lakh or more. UPI needs a vpa account and is capped at ₹1 lakh.", "Pass scheduled_for (ISO 8601) to queue it; a queued payout can be cancelled."],
      },
      { method: "POST", path: "/payouts/:id/cancel", summary: "Cancel a queued payout", permission: "payouts:write" },
    ],
  },
];

const ERRORS: [number, string, string][] = [
  [400, "BAD_REQUEST", "The body or query is invalid. When fields failed validation, error.details lists each one and why."],
  [401, "UNAUTHORIZED", "No key, an unknown key, or a revoked key."],
  [403, "FORBIDDEN", "The key or role may not do this, or a test key was used with X-Environment: LIVE."],
  [404, "NOT_FOUND", "No such object in this environment. Test and live data never mix."],
  [409, "CONFLICT", "The object is in the wrong state (such as refunding more than was captured), or an Idempotency-Key was reused with a different body."],
  [429, "RATE_LIMITED", "Too many attempts, such as repeated failed sign-ins. The message says how long to wait."],
  [500, "INTERNAL", "Our fault. The request id in the body and in X-Request-Id lets us find it."],
];

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-sm border border-line bg-bg/70 p-3 font-mono text-[11.5px] leading-relaxed text-muted">{children}</pre>;
}

export const DOC_SECTIONS = [
  ["start", "Quickstart"], ["auth", "Authentication"], ["money", "Amounts and environments"], ["idempotency", "Idempotency"], ["errors", "Errors"],
  ...GROUPS.map((g) => [g.id, g.title] as [string, string]), ["webhooks", "Webhooks"],
] as const;

/** The API reference, shared by the public /docs page and the dashboard. */
export function ApiReference() {
  return (
    <div className="grid max-w-[78ch] gap-12 text-[14px] leading-relaxed text-fg/85">
      <section id="start" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold tracking-tight text-fg">Quickstart</h2>
        <p className="mb-3">Create a test key under Developers, API keys, then create your first payment. Test keys move no real money, and the risk model scores test payments the same way it scores live ones.</p>
        <Code>{`curl ${BASE}/payments \\
  -H "Authorization: Bearer $RAZORFLOW_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: 6f1c2d0e-order-KB-10421" \\
  -d '{"amount":129900,"customer_id":"cus_4T8JLX","method":"UPI","description":"Order KB-10421"}'`}</Code>
      </section>

      <section id="auth" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold tracking-tight text-fg">Authentication</h2>
        <p className="mb-2">Send a secret key as a Bearer token. Keys start with <code className="font-mono text-[12.5px] text-accent">rf_test_</code> or <code className="font-mono text-[12.5px] text-accent">rf_live_</code>, and the prefix decides which environment the request runs in.</p>
        <p className="mb-2">A key is shown once, when you create it. We store only its SHA-256 digest, so a lost key can’t be recovered: revoke it and make another.</p>
        <p>Keys can create and read payments, links, invoices, subscriptions, refunds and payouts. Managing keys, webhooks, your team or fraud reviews needs a person signed in to the dashboard.</p>
      </section>

      <section id="money" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold tracking-tight text-fg">Amounts and environments</h2>
        <p className="mb-2">Every amount is an integer number of paise: ₹1,299 is <code className="font-mono text-[12.5px]">129900</code>. There are no floating-point amounts anywhere in the API.</p>
        <p>Test and live are separate books. An id from one doesn&apos;t exist in the other.</p>
      </section>

      <section id="idempotency" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold tracking-tight text-fg">Idempotency</h2>
        <p>Networks fail after the money moves. Send an <code className="font-mono text-[12.5px]">Idempotency-Key</code> (up to 64 characters, unique per operation) on every create. A retry with the same key and body returns the original response with <code className="font-mono text-[12.5px]">Idempotent-Replayed: true</code>. The same key with a different body is refused with 409. Payouts require a key.</p>
      </section>

      <section id="errors" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold tracking-tight text-fg">Errors</h2>
        <p className="mb-3">Errors share one shape, and every response carries an <code className="font-mono text-[12.5px]">X-Request-Id</code>.</p>
        <Json value={{ error: { code: "BAD_REQUEST", message: "Some fields are invalid.", details: [{ field: "body.amount", message: "Too small: expected number to be >=100" }], request_id: "req_3604e90b0fa8407f" } }} maxHeight={200} />
        <table className="mt-4 w-full text-[13px]">
          <tbody className="divide-y divide-line">
            {ERRORS.map(([s, c, d]) => <tr key={c}><td className="py-2 pr-3 align-top font-mono text-faint tnum">{s}</td><td className="py-2 pr-3 align-top font-mono text-[12px] text-fg">{c}</td><td className="py-2 text-muted">{d}</td></tr>)}
          </tbody>
        </table>
      </section>

      {GROUPS.map((g) => (
        <section key={g.id} id={g.id} className="scroll-mt-24">
          <h2 className="mb-2 text-xl font-semibold tracking-tight text-fg">{g.title}</h2>
          <p className="mb-5 text-muted">{g.intro}</p>
          <div className="grid gap-6">
            {g.endpoints.map((e) => (
              <article key={e.method + e.path} className="grid gap-2.5 border-t border-line pt-4">
                <h3 className="flex flex-wrap items-center gap-2 font-mono text-[13px]">
                  <span className={e.method === "GET" ? "rounded-[4px] bg-info-soft px-1.5 py-0.5 text-[11px] text-info" : "rounded-[4px] bg-ok-soft px-1.5 py-0.5 text-[11px] text-ok"}>{e.method}</span>
                  <span className="text-fg">{e.path}</span>
                </h3>
                <p className="text-[13.5px]">{e.summary}. <span className="text-faint">Needs {e.permission}.</span></p>
                {e.notes && <ul className="grid list-disc gap-1 pl-5 text-[13px] text-muted">{e.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
                {e.body !== undefined && <><div className="text-xs text-faint">Request body</div><Json value={e.body} maxHeight={240} /></>}
                {e.response !== undefined && <><div className="text-xs text-faint">Response</div><Json value={e.response} maxHeight={240} /></>}
              </article>
            ))}
          </div>
        </section>
      ))}

      <section id="webhooks" className="scroll-mt-24">
        <h2 className="mb-3 text-xl font-semibold tracking-tight text-fg">Webhooks</h2>
        <p className="mb-3">We POST events such as <code className="font-mono text-[12.5px]">payment.captured</code>, <code className="font-mono text-[12.5px]">payment.failed</code>, <code className="font-mono text-[12.5px]">refund.processed</code> and <code className="font-mono text-[12.5px]">invoice.paid</code> to your endpoint. A delivery that doesn&apos;t get a 2xx is retried with backoff. Receivers should dedupe on <code className="font-mono text-[12.5px]">X-RazorFlow-Event-Id</code>, since a replay reuses it.</p>
        <p className="mb-3">Verify every delivery. The signature header is <code className="font-mono text-[12.5px]">t=&lt;unix seconds&gt;,v1=&lt;hex&gt;</code>, an HMAC-SHA256 of <code className="font-mono text-[12.5px]">t.body</code> with your endpoint&apos;s signing secret. Reject it if t is more than five minutes old.</p>
        <Code>{`import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(body: string, header: string, secret: string) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = createHmac("sha256", secret).update(\`\${t}.\${body}\`).digest();
  const given = Buffer.from(v1, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}`}</Code>
      </section>
    </div>
  );
}
