# RazorFlow

**Payments are infrastructure. We made them intelligent.**

RazorFlow is a payment platform for Indian businesses: payments, payment links, GST invoices, subscriptions, payouts, a fraud and risk centre, analytics and a developer portal. Six small machine-learning models run the intelligence. There is no language model anywhere in it.

It is a portfolio project. The business (Kesar Bazaar), its customers and its money are synthetic, and the bank is simulated. Everything else is real: the API, the database, the role checks, the idempotency, the webhook signatures and the trained models.

## Try it

**Live demo: https://razorflow-web.onrender.com/demo** (free hosting: the first visit after a quiet spell takes about a minute while the servers wake up). Or run it locally (below), open http://localhost:3000 and choose **Explore the demo**. Pick a role: Owner, Admin, Developer, Finance, Support or Viewer. Each sees and can do different things, enforced by the API rather than by hidden buttons. A new simulated payment arrives every 12 seconds.

## What's inside

| | |
|---|---|
| **Overview** | KPIs for 24h, 7d, 30d, 90d or 1y against the previous period, a volume chart, a live payment feed, insight cards, payment-method mix, settlements and volume by state |
| **Payments** | Filterable list, create flow (link, checkout URL, API request, QR), detail page with timeline, risk explanation, refunds, capture and a request/response inspector |
| **Links, invoices, subscriptions, payouts** | QR and share for links; a GST invoice builder (CGST+SGST or IGST by state) with a live preview; MRR, ARR, churn and renewals; a five-step payout flow with an Idempotency-Key |
| **Customers** | Search, then a 360 view: spend by month, RFM segment from the k-means model, saved methods and an activity timeline |
| **Fraud & risk** | Review queue (approve, or refund before a chargeback), score distribution, top reasons, and a model card comparing the model with the rules it replaced |
| **Flow models** | Ask a question or pick one. A classifier routes it to a tested analysis, and the steps stream as they run |
| **Analytics** | Period comparison, payment methods, failure reasons, payment sizes, success by hour, retention cohorts, geography |
| **Developers** | API reference, a playground that sends real requests, API keys (secret shown once) and a webhook inspector with replay |
| **Settings** | Profile and permissions, your sessions (end any of them), and for Owners and Admins: 2FA coverage, masked credentials, sign-ins and an audit log |

The command palette (Ctrl/⌘ K) searches pages, actions and live data. On phones the sidebar becomes a bottom bar.

## The models

All are trained on the demo merchant's own history by `services/ml`. Each one reports how it was measured.

| Model | Method | Used for |
|---|---|---|
| Chargeback risk | Gradient-boosted trees (scikit-learn), Platt-calibrated | Scores every payment 0–100: review at 60, block at 85 |
| Unusual payments | Isolation Forest | Flags payments unlike the rest of the book |
| Failure spikes | Binomial test per method × bank, Benjamini–Hochberg corrected | "Why did failures increase today?" |
| Volume forecast | Ridge regression on calendar features, bootstrap interval | "Predict next month's volume" |
| Customer segments | k-means on recency, frequency and monetary value | Champions, loyal, promising, needs attention, dormant |
| Question routing | TF-IDF + logistic regression | Sends a typed question to the right analysis, or says it can't answer |

The risk model is evaluated on the newest 25% of payments after training on the oldest 75%. On that holdout it reaches PR-AUC 0.636, against 0.511 for the hand-written rules. Reviewing the top 1% of payments catches 83% of chargebacks, against 63% for the rules. The model card in the risk centre lists the limits, including that payments the rules blocked never got a label.

If the ML service is down, the API scores payments with the rules and labels them `rules-v1`.

## Architecture

```
apps/web     Next.js 16 (App Router), React 19, Tailwind v4, Framer Motion, GSAP, Zustand
apps/api     Express 5, Prisma 7 on PostgreSQL, zod, JWT sessions, RBAC
services/ml  FastAPI + scikit-learn
```

- The browser talks only to the web origin. `/api/*` is proxied to the API, so the session cookie stays first-party: httpOnly, SameSite=Lax, and backed by a revocable session row.
- Money is integer paise everywhere. TEST and LIVE are separate books, chosen by the `X-Environment` header or by the API key's prefix.
- Writes must be JSON, which blocks cross-site form posts. Every create accepts an `Idempotency-Key`, and payouts require one.
- Roles are permission sets (`payments:write`, `risk:review`, ...). Routes ask for permissions, never for roles.
- API keys are stored as SHA-256 digests and shown once. Keys can't manage keys, webhooks, the team or fraud reviews.
- Webhooks are signed `t=…,v1=HMAC-SHA256(t.body)`. Every delivery attempt is stored and can be replayed.

## Run it locally

You need Node 20+, Python 3.11+ and PostgreSQL.

```sh
npm install
cp apps/api/.env.example apps/api/.env      # set DATABASE_URL and a 32+ character JWT_SECRET
npm run db:migrate
npm run db:seed                             # a year of synthetic payments; wipes the database first

# train and start the models
npm run ml:export -w apps/api               # writes services/ml/data/training.csv
cd services/ml
python -m venv .venv && .venv/bin/pip install -e ".[dev]"   # Windows: .venv\Scripts\pip
.venv/bin/python -m razorflow_ml.train
.venv/bin/python -m razorflow_ml            # http://127.0.0.1:8020
cd ../..

npm run dev:api                             # http://127.0.0.1:4000
npm run dev:web                             # http://localhost:3000
```

### With Docker

```sh
JWT_SECRET=$(openssl rand -hex 48) docker compose up --build
```

On first start the `setup` service migrates the database, seeds it if it's empty and exports the training set. The `ml` service then trains and serves the models, and the API and web app start once those are ready. The web app runs at http://localhost:3000.

## Tests and checks

```sh
npm test                    # API: role permissions, plus integration tests against the seeded database
npm run typecheck
npm run lint -w apps/web
cd services/ml && .venv/bin/python -m pytest
```

The integration tests sign in as demo roles and write only to the TEST environment. They cover sessions and sign-out, CSRF, role limits, validation, idempotent replays, environment isolation, payout keys and API key authentication.

## Deploying

`render.yaml` deploys everything on Render's free plan, with nothing that expires:

- **razorflow-web**: the site, from `apps/web/Dockerfile`. `API_URL` points its `/api` proxy at the API.
- **razorflow-api**: from `apps/api/Dockerfile.render`, which runs Postgres inside the same container. The demo world is seeded while the image builds, so a cold start takes seconds, not minutes. Anything written while it runs is lost when the instance restarts, so the demo resets itself.
- **razorflow-ml**: the model service, serving the trained models in `services/ml/artifacts`.

Free instances sleep after 15 idle minutes and take about a minute to wake. The landing page wakes the API in the background, and the demo sign-in waits for it. Each new deploy reseeds a year of history ending on the build date.

For a persistent database instead, use `apps/api/Dockerfile` with any Postgres (`DATABASE_URL`) and run its `setup` stage once.

## Not real

No real bank, card network or UPI rail is connected, and no real money moves. The gateway's latencies, declines and settlements are simulated from distributions. No email is sent: sending an invoice changes its status, and outside production a password-reset link is written to the API log.
