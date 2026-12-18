import Link from "next/link";
import { Mark } from "@/components/brand";
import { MarketingNav } from "@/components/landing/nav";
import { Pipeline } from "@/components/landing/pipeline";
import { WakeApi } from "@/components/wake-api";

const MERCHANTS = ["Kesar Bazaar", "Nilgiri Brew Co.", "Pashmina Lane", "Coromandel Ceramics", "Chettinad Looms", "Konkan Kitchenware", "Thar Textiles"];

const PRODUCTS = [
  { name: "Payments", body: "UPI, cards, netbanking and wallets through one integration, with idempotent create and manual or automatic capture." },
  { name: "Payment links", body: "A shareable link and QR for any amount, with expiry, partial payments off, and a record of who paid." },
  { name: "Invoices", body: "GST-correct invoices with HSN codes, CGST/SGST or IGST by place of supply, sent and tracked to paid." },
  { name: "Subscriptions", body: "Plans, trials and renewals with retries for failed mandates, and MRR you can reconcile to the ledger." },
  { name: "Payouts", body: "IMPS, NEFT, RTGS and UPI payouts with IFSC and VPA validation, scheduled or instant, each with its UTR." },
  { name: "Ledger", body: "Every rupee in and out as an append-only entry with a running balance, so settlements always add up." },
];

const MODELS = [
  { name: "Chargeback risk", kind: "Gradient-boosted trees, calibrated", says: "Probability a payment turns into a chargeback, with the features that pushed it up." },
  { name: "Unusual payments", kind: "Isolation Forest", says: "Payments that look unlike the last 30 days of your own traffic." },
  { name: "Failure spikes", kind: "Exact binomial test, BH-corrected", says: "Which bank, method or hour is failing more than its own baseline, and whether that is noise." },
  { name: "Volume forecast", kind: "Ridge regression, bootstrap intervals", says: "Next week's volume with an 80% range, backtested on the previous 28 days." },
  { name: "Customer segments", kind: "k-means on RFM", says: "Champions, at-risk and dormant customers, by recency, frequency and spend." },
  { name: "Question routing", kind: "TF-IDF + logistic regression", says: "Maps a typed question to the analysis that answers it. No language model, no made-up numbers." },
];

const CURL = `curl https://api.razorflow.dev/v1/payments \\
  -u rzf_test_••••••••: \\
  -H "Idempotency-Key: ord_8812-attempt-1" \\
  -d amount=249900 \\
  -d currency=INR \\
  -d method=upi \\
  -d customer=cus_Hk29xQm4Lp`;

const RESPONSE = `{
  "id": "pay_Q7vM2kTn8RwXa1",
  "status": "captured",
  "amount": 249900,
  "method": "upi",
  "risk": { "score": 4, "level": "low", "model": "gbm-2026.12.17" },
  "fee": 0,
  "settles_at": "2026-12-20T11:00:00+05:30"
}`;

export default function Landing() {
  return (
    <>
      <WakeApi />
      <MarketingNav />
      <main id="main">
        {/* Hero ------------------------------------------------------------ */}
        <section className="relative overflow-hidden pt-32 pb-20 md:pt-40">
          <div aria-hidden className="grid-bg absolute inset-0 [mask-image:radial-gradient(ellipse_70%_60%_at_50%_30%,black,transparent)]" />
          <div aria-hidden className="absolute left-1/2 top-24 h-[420px] w-[820px] -translate-x-1/2 rounded-full bg-accent/10 blur-[120px]" />
          <div className="relative mx-auto max-w-[1200px] px-5">
            <div className="max-w-[880px]">
              <p className="mb-6 text-[13px] text-muted">Payments are infrastructure. We made them intelligent.</p>
              <h1 className="text-display font-semibold text-balance">Move money at the speed of your business.</h1>
              <p className="mt-6 max-w-[560px] text-[17px] leading-relaxed text-muted">
                One intelligent infrastructure for payments, payouts, subscriptions and financial operations.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link href="/signup" className="inline-flex h-11 items-center rounded-sm bg-fg px-5 text-sm font-medium text-bg transition-colors hover:bg-white">Start building</Link>
                <Link href="/demo" className="inline-flex h-11 items-center rounded-sm border border-line-strong px-5 text-sm font-medium transition-colors hover:bg-white/5">Explore the platform</Link>
              </div>
            </div>
            <div className="mt-16">
              <Pipeline />
            </div>
          </div>
        </section>

        {/* Merchants --------------------------------------------------------- */}
        <section aria-labelledby="trusted" className="border-y border-line py-10">
          <div className="mx-auto max-w-[1200px] px-5">
            <h2 id="trusted" className="text-[13px] text-faint">The demo runs a year of trade for a marketplace of Indian sellers like these, all fictional.</h2>
            <ul className="mt-6 flex flex-wrap items-center gap-x-10 gap-y-4 text-[17px] font-medium tracking-tight text-muted/80">
              {MERCHANTS.map((m) => <li key={m}>{m}</li>)}
            </ul>
          </div>
        </section>

        {/* Platform ----------------------------------------------------------- */}
        <section id="platform" className="py-24 md:py-32">
          <div className="mx-auto max-w-[1200px] px-5">
            <div className="grid gap-12 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div className="md:sticky md:top-28 md:self-start">
                <h2 className="text-[clamp(1.9rem,3.4vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.035em] text-balance">Everything money touches, in one operating system.</h2>
                <p className="mt-5 max-w-[420px] text-[15px] leading-relaxed text-muted">
                  Collect, bill, pay out and reconcile without stitching five vendors together. Every product writes to the same ledger, so finance and engineering read the same numbers.
                </p>
              </div>
              <ul className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2">
                {PRODUCTS.map((p) => (
                  <li key={p.name} className="bg-bg p-6">
                    <h3 className="text-[15px] font-medium">{p.name}</h3>
                    <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{p.body}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Risk models ------------------------------------------------------ */}
        <section id="risk" className="border-t border-line bg-surface/40 py-24 md:py-32">
          <div className="mx-auto max-w-[1200px] px-5">
            <div className="max-w-[720px]">
              <h2 className="text-[clamp(1.9rem,3.4vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.035em] text-balance">Trained models, not a chatbot.</h2>
              <p className="mt-5 text-[15px] leading-relaxed text-muted">
                Intelligence in RazorFlow is six small models trained on your own payment history. Each one says what it predicts, how sure it is, and how it was measured. On the demo’s holdout month, the risk model catches 83% of chargebacks while reviewing 1% of payments; the rules it replaced caught 63%.
              </p>
            </div>
            <div className="mt-14 overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[720px] text-left text-[13.5px]">
                <thead className="border-b border-line text-xs text-faint">
                  <tr><th className="px-5 py-3 font-normal">Model</th><th className="px-5 py-3 font-normal">Method</th><th className="px-5 py-3 font-normal">What it tells you</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {MODELS.map((m) => (
                    <tr key={m.name}>
                      <td className="px-5 py-4 font-medium whitespace-nowrap">{m.name}</td>
                      <td className="px-5 py-4 text-muted whitespace-nowrap">{m.kind}</td>
                      <td className="px-5 py-4 text-muted">{m.says}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="mt-10 grid grid-cols-2 gap-6 md:grid-cols-4">
              {[["0.636", "PR-AUC on holdout, rules 0.511"], ["83%", "of chargebacks caught at a 1% review budget"], ["< 15 ms", "median scoring time per payment"], ["Rules fallback", "if the model service is down, payments still flow"]].map(([v, k]) => (
                <div key={k} className="flex flex-col-reverse border-l border-line-strong pl-4">
                  <dt className="mt-1 text-xs text-faint">{k}</dt>
                  <dd className="text-2xl font-semibold tracking-tight tnum">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Developers --------------------------------------------------------- */}
        <section id="developers" className="py-24 md:py-32">
          <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 md:grid-cols-2">
            <div>
              <h2 className="text-[clamp(1.9rem,3.4vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.035em] text-balance">An API you can read in one sitting.</h2>
              <p className="mt-5 max-w-[460px] text-[15px] leading-relaxed text-muted">
                Amounts are integer paise. Every write takes an Idempotency-Key. Test and live keys never see each other’s data. Webhooks are signed with HMAC-SHA256 and can be replayed from the dashboard.
              </p>
              <ul className="mt-8 grid gap-3 text-[14px]">
                {["A playground that sends real requests to your test environment", "Webhook inspector with headers, payload, every attempt and replay", "Errors that name the field and the fix, with a request id"].map((t) => (
                  <li key={t} className="flex gap-3 text-muted"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />{t}</li>
                ))}
              </ul>
              <Link href="/docs" className="mt-9 inline-flex h-10 items-center rounded-sm border border-line-strong px-4 text-sm hover:bg-white/5">Read the API reference</Link>
            </div>
            <div className="min-w-0 overflow-hidden rounded-lg border border-line bg-surface shadow-pop">
              <div className="flex items-center justify-between border-b border-line px-4 py-2.5 text-xs text-faint">
                <span>Create a payment</span><span className="rounded-[4px] bg-warn-soft px-1.5 py-0.5 text-warn">Test mode</span>
              </div>
              <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed text-muted"><code>{CURL}</code></pre>
              <div className="border-t border-line px-4 py-2 text-xs text-faint">200 OK · 212 ms</div>
              <pre className="overflow-x-auto border-t border-line bg-bg/60 p-4 font-mono text-[12.5px] leading-relaxed text-fg/90"><code>{RESPONSE}</code></pre>
            </div>
          </div>
        </section>

        {/* Security ----------------------------------------------------------- */}
        <section id="security" className="border-t border-line py-24 md:py-32">
          <div className="mx-auto max-w-[1200px] px-5">
            <h2 className="max-w-[640px] text-[clamp(1.9rem,3.4vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.035em] text-balance">Security you can check, not just a badge.</h2>
            <div className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ["Revocable sessions", "Sessions live in the database. Sign out one device, or all of them, and the token stops working on the next request."],
                ["Six roles", "Owner, Admin, Developer, Finance, Support and Viewer. Developers can create payments in test, never in live."],
                ["Keys shown once", "Secret keys are stored as SHA-256 hashes. The dashboard shows the last four characters and nothing else."],
                ["Signed webhooks", "Each delivery carries a timestamped HMAC signature, so your server can reject anything forged or replayed."],
                ["Audit log", "Every sign-in, key change, refund and payout is recorded with who did it, from where, and when."],
                ["Idempotent money", "Payouts require an Idempotency-Key. Retrying a timed-out request can never pay someone twice."],
              ].map(([t, b]) => (
                <div key={t}>
                  <h3 className="text-[15px] font-medium">{t}</h3>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{b}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Scale ---------------------------------------------------------------- */}
        <section className="border-t border-line bg-surface/40 py-20">
          <div className="mx-auto max-w-[1200px] px-5">
            <h2 className="text-[15px] font-medium">What the demo merchant processed in the last year</h2>
            <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-4">
              {[["49,887", "payments"], ["₹24.9 Cr", "gross volume"], ["13,110", "customers across 28 cities"], ["97.4%", "payment success rate"]].map(([v, k]) => (
                <div key={k} className="flex flex-col-reverse bg-bg px-6 py-7">
                  <dt className="mt-1 text-[13px] text-faint">{k}</dt>
                  <dd className="text-[clamp(1.6rem,3vw,2.25rem)] font-semibold tracking-tight tnum">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-faint">Synthetic data from a seeded generator: festive-season peaks, a UPI bank incident, a fraud ring and chargebacks that arrive weeks later.</p>
          </div>
        </section>

        {/* CTA ------------------------------------------------------------------- */}
        <section className="py-28">
          <div className="mx-auto max-w-[1200px] px-5">
            <div className="relative overflow-hidden rounded-lg border border-line-strong bg-surface px-8 py-14 md:px-14">
              <div aria-hidden className="absolute -right-24 -top-24 size-80 rounded-full bg-accent/15 blur-[90px]" />
              <h2 className="relative max-w-[620px] text-[clamp(1.9rem,3.4vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.035em]">Open the dashboard a finance team would use.</h2>
              <p className="relative mt-4 max-w-[520px] text-[15px] text-muted">No sign-up. Pick a role and see what it can and can’t do, with payments arriving live.</p>
              <div className="relative mt-8 flex flex-wrap gap-3">
                <Link href="/demo" className="inline-flex h-11 items-center rounded-sm bg-fg px-5 text-sm font-medium text-bg hover:bg-white">Explore the demo</Link>
                <Link href="/signup" className="inline-flex h-11 items-center rounded-sm border border-line-strong px-5 text-sm font-medium hover:bg-white/5">Create an account</Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line py-12">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-5 md:flex-row md:justify-between">
          <div className="max-w-xs">
            <Mark />
            <p className="mt-3 text-[13px] text-faint">RazorFlow is a portfolio project. It moves no real money and every business, customer and payment in it is synthetic.</p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-14 gap-y-2 text-[13px] text-muted sm:grid-cols-3">
            <Link href="/demo" className="hover:text-fg">Demo</Link>
            <Link href="/docs" className="hover:text-fg">API reference</Link>
            <Link href="/login" className="hover:text-fg">Sign in</Link>
            <a href="#risk" className="hover:text-fg">Risk models</a>
            <a href="#security" className="hover:text-fg">Security</a>
            <Link href="/signup" className="hover:text-fg">Create account</Link>
          </nav>
        </div>
      </footer>
    </>
  );
}
