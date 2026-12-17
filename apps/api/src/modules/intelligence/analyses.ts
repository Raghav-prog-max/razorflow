import { prisma } from "../../lib/prisma.ts";
import { mlPost } from "../../ml/client.ts";
import { methodBreakdown } from "../analytics/service.ts";
import { segmentation } from "./segments.ts";
import { FINAL, SUCCESS, type Scope, base, dailyVolume, daysAgo, failureSegments, inr, istToday, paymentRows, pct, pp } from "./queries.ts";
import type { Answer, Block, Intent, Step } from "./types.ts";

type Analysis = (s: Scope, step: Step) => Promise<Answer>;
const METHOD_NAME: Record<string, string> = { UPI: "UPI", CARD: "Card", NETBANKING: "Netbanking", WALLET: "Wallet" };

const failuresToday: Analysis = async (s, step) => {
  step("Counting the last 24 hours' failures by method × bank against the 14 days before");
  const f = await failureSegments(s);
  step("Testing each segment against its own history (binomial test, Benjamini–Hochberg)");
  const today = new Date(Date.now() - 86_400_000);
  const hourly = await prisma.$queryRaw<{ hour: number; today: boolean; attempts: bigint; failures: bigint }[]>`
    SELECT EXTRACT(HOUR FROM p."createdAt" AT TIME ZONE 'Asia/Kolkata')::int AS hour, (p."createdAt" >= ${today}) AS today,
           COUNT(*) FILTER (WHERE ${FINAL}) AS attempts, COUNT(*) FILTER (WHERE p.status = 'FAILED' AND p."failureReason" NOT LIKE 'Blocked%') AS failures
    FROM "Payment" p WHERE ${base(s)} AND p."createdAt" >= ${daysAgo(14, today)} GROUP BY 1, 2`;
  const nowHour = new Date(Date.now() + 330 * 60_000).getUTCHours();
  // The last 24 hours in clock order, ending at the current hour.
  const hours = Array.from({ length: 24 }, (_, i) => (nowHour + 1 + i) % 24);
  const rate = (h: number, t: boolean) => {
    const r = hourly.find((x) => x.hour === h && x.today === t);
    return r && Number(r.attempts) ? Number(r.failures) / Number(r.attempts) : 0;
  };
  const flagged = f.segments?.filter((x) => x.anomalous) ?? [];
  const blocks: Block[] = [];
  const delta = f.today_rate - f.baseline_rate;
  let text: string;
  if (!f.segments) {
    text = `Failures are at ${pct(f.today_rate, 2)} over the last 24 hours against ${pct(f.baseline_rate, 2)} in the 14 days before. The anomaly detector is offline, so no segment can be singled out with confidence.`;
  } else if (flagged.length) {
    const top = flagged[0]!;
    const excess = flagged.reduce((a, x) => a + x.excess_failures, 0);
    text = `Failures are at ${pct(f.today_rate, 2)} over the last 24 hours versus ${pct(f.baseline_rate, 2)} normally (${pp(delta)}). ` +
      `${flagged.length === 1 ? "One segment explains it" : `${flagged.length} segments explain it`}: ${top.label} is failing ${pct(top.current_rate)} of attempts against ` +
      `${pct(top.baseline_rate)} in its own history — ${top.current_failures} failures where about ${Math.round(top.expected_failures)} were expected ` +
      `(p ${top.p_value < 1e-6 ? "< 10⁻⁶" : `= ${top.p_value.toExponential(1)}`}). Together the flagged segments account for ~${Math.round(excess)} excess failures; every other method × bank pair is within normal variation.`;
  } else {
    text = `Failures are at ${pct(f.today_rate, 2)} over the last 24 hours versus ${pct(f.baseline_rate, 2)} normally. No method × bank segment is out of line with its own history after correcting for multiple comparisons, so this looks like ordinary variation.`;
  }
  blocks.push({ type: "text", text });
  blocks.push({ type: "metrics", items: [
    { label: "Failure rate, 24h", value: f.today_rate, format: "pct", delta, good: "down" },
    { label: "Failed payments, 24h", value: f.today_failures, format: "int" },
    { label: "Segments flagged", value: flagged.length, format: "int" },
  ] });
  blocks.push({ type: "chart", kind: "line", title: "Failure rate by hour (IST)", format: "pct", x: hours.map((h) => `${String(h).padStart(2, "0")}:00`), series: [
    { name: "Last 24 hours", values: hours.map((h) => rate(h, true)) }, { name: "14 days before", values: hours.map((h) => rate(h, false)) },
  ] });
  if (f.segments) {
    blocks.push({ type: "table", title: "Segments tested", columns: [
      { key: "segment", label: "Method · bank", format: "text" }, { key: "today", label: "Today", format: "pct" }, { key: "baseline", label: "Baseline", format: "pct" },
      { key: "failures", label: "Failures", format: "int" }, { key: "verdict", label: "Verdict", format: "text" },
    ], rows: f.segments.slice(0, 6).map((x) => ({ segment: x.label, today: x.current_rate, baseline: x.baseline_rate, failures: x.current_failures, verdict: x.anomalous ? "anomalous" : "normal" })) });
  }
  const references: string[] = [];
  const top = flagged[0];
  if (top) {
    const [method, bank] = top.key.split(":");
    const recent = await prisma.payment.findMany({ where: { ...s, status: "FAILED", methodType: method as "UPI", bank, createdAt: { gte: today } }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true } });
    references.push(...recent.map((r) => r.id));
    blocks.push({ type: "payments", title: `Latest failures in ${top.label}`, rows: await paymentRows(references) });
    const reasons = await prisma.payment.groupBy({ by: ["failureReason"], where: { ...s, status: "FAILED", methodType: method as "UPI", bank, createdAt: { gte: today } }, _count: true, orderBy: { _count: { failureReason: "desc" } }, take: 3 });
    if (reasons[0]) blocks.push({ type: "text", text: `Most common reason in that segment: “${reasons[0].failureReason}” (${reasons[0]._count} of ${top.current_failures}). That points at the issuer, not your integration.` });
  }
  blocks.push({ type: "evidence", model: f.segments ? "binomial test per segment · BH @ 1%" : "ML offline", detail: "Each segment is compared only with its own past, so a bank that always fails more is not flagged for being itself." });
  return {
    intent: "failures_today", title: "Why failures moved in the last 24 hours", blocks, references, followups: ["best_method", "summary_today", "unusual_patterns"],
    actions: top ? [{ label: `Open failed ${top.label} payments`, href: `/dashboard/transactions?status=FAILED&method=${top.key.split(":")[0]}` }] : [{ label: "Open failed payments", href: "/dashboard/transactions?status=FAILED" }],
  };
};

const highestRisk: Analysis = async (s, step) => {
  step("Ranking the last 7 days of payments by model risk score");
  const since = daysAgo(7);
  const rows = await prisma.riskAssessment.findMany({
    where: { payment: { ...s, createdAt: { gte: since } } }, orderBy: [{ score: "desc" }, { createdAt: "desc" }], take: 10,
    include: { payment: { select: { id: true, amount: true, status: true, methodType: true, createdAt: true, customer: { select: { name: true } } } } },
  });
  const [high, pending] = await Promise.all([
    prisma.riskAssessment.aggregate({ where: { level: "HIGH", payment: { ...s, createdAt: { gte: since } } }, _count: true }),
    prisma.riskAssessment.count({ where: { decision: "REVIEW", reviewedAt: null, payment: s } }),
  ]);
  const valueAtRisk = rows.filter((r) => r.payment.status === "CAPTURED").reduce((a, r) => a + r.payment.amount, 0);
  const reasonsOf = (r: (typeof rows)[number]) => (r.reasons as { label: string }[]).slice(0, 3).map((x) => x.label).join(" · ");
  const top = rows[0];
  return {
    intent: "highest_risk", title: "Highest-risk payments, last 7 days",
    blocks: [
      { type: "text", text: top
        ? `${high._count} payments scored high risk this week. The riskiest is ${top.payment.id} — ${inr(top.payment.amount)} by ${METHOD_NAME[top.payment.methodType]}, score ${top.score}/100, because: ${reasonsOf(top).toLowerCase()}. ${pending ? `${pending} held payments are waiting for a reviewer.` : "Nothing is waiting for review."}`
        : "No payments were scored in the last 7 days." },
      { type: "metrics", items: [
        { label: "High risk (7d)", value: high._count, format: "int" }, { label: "Awaiting review", value: pending, format: "int" },
        { label: "Captured value in top 10", value: valueAtRisk, format: "inr" },
      ] },
      { type: "payments", title: "Top 10 by risk score", rows: rows.map((r) => ({ id: r.payment.id, amount: r.payment.amount, status: r.payment.status, method: r.payment.methodType, customer: r.payment.customer.name, at: r.payment.createdAt.toISOString(), score: r.score, note: reasonsOf(r) })) },
      { type: "evidence", model: top?.modelVersion ?? "—", detail: "Scores are the calibrated chance of a chargeback; reasons are the features that move each score most." },
    ],
    references: rows.map((r) => r.payment.id), followups: ["unusual_patterns", "failures_today"],
    actions: [{ label: "Open the review queue", href: "/dashboard/risk" }],
  };
};

const bestMethod: Analysis = async (s, step) => {
  step("Comparing success rate, latency and share by payment method (30 days vs the 30 before)");
  const now = new Date();
  const [cur, prev] = await Promise.all([methodBreakdown(s, daysAgo(30), now), methodBreakdown(s, daysAgo(60), daysAgo(30))]);
  step("Looking for hours where a method fails disproportionately");
  const card = await prisma.$queryRaw<{ evening: boolean; attempts: bigint; failures: bigint }[]>`
    SELECT EXTRACT(HOUR FROM p."createdAt" AT TIME ZONE 'Asia/Kolkata') BETWEEN 20 AND 22 AS evening,
           COUNT(*) FILTER (WHERE ${FINAL}) AS attempts, COUNT(*) FILTER (WHERE p.status = 'FAILED' AND p."failureReason" NOT LIKE 'Blocked%') AS failures
    FROM "Payment" p WHERE ${base(s)} AND p."methodType" = 'CARD' AND p."createdAt" >= ${daysAgo(30)} GROUP BY 1`;
  const ev = card.find((c) => c.evening);
  const rest = card.find((c) => !c.evening);
  const evRate = ev && Number(ev.attempts) ? Number(ev.failures) / Number(ev.attempts) : 0;
  const restRate = rest && Number(rest.attempts) ? Number(rest.failures) / Number(rest.attempts) : 0;
  const total = cur.reduce((a, m) => a + m.volume, 0);
  const ranked = [...cur].filter((m) => m.payments > 20).sort((a, b) => b.success_rate - a.success_rate);
  const best = ranked[0];
  const worst = ranked[ranked.length - 1];
  return {
    intent: "best_method", title: "Payment method performance",
    blocks: [
      { type: "text", text: best && worst
        ? `${METHOD_NAME[best.method]} performs best: ${pct(best.success_rate, 2)} of attempts succeed at a median ${best.latency_p50} ms, and it carries ${pct(best.volume / Math.max(total, 1))} of volume. ${METHOD_NAME[worst.method]} is weakest at ${pct(worst.success_rate, 2)}.` +
          (evRate > restRate * 1.5 ? ` Card failures concentrate between 8 PM and 11 PM IST (${pct(evRate)} failing vs ${pct(restRate)} at other hours) — issuer authentication load, not your checkout.` : "")
        : "Not enough payments in the last 30 days to compare methods." },
      { type: "chart", kind: "bar", title: "Success rate by method", format: "pct", x: cur.map((m) => METHOD_NAME[m.method] ?? m.method), series: [
        { name: "Last 30 days", values: cur.map((m) => m.success_rate) },
        { name: "30 days before", values: cur.map((m) => prev.find((p) => p.method === m.method)?.success_rate ?? 0) },
      ] },
      { type: "table", title: "By method", columns: [
        { key: "method", label: "Method", format: "text" }, { key: "success", label: "Success", format: "pct" }, { key: "change", label: "Δ vs prior", format: "text" },
        { key: "p50", label: "p50 latency", format: "ms" }, { key: "share", label: "Volume share", format: "pct" },
      ], rows: cur.map((m) => {
        const p = prev.find((x) => x.method === m.method);
        return { method: METHOD_NAME[m.method] ?? m.method, success: m.success_rate, change: p ? pp(m.success_rate - p.success_rate) : "—", p50: m.latency_p50, share: m.volume / Math.max(total, 1) };
      }) },
      { type: "evidence", model: "SQL over the ledger", detail: "Success = captured ÷ (captured + failed). Risk blocks are excluded from method failures." },
    ],
    references: [], followups: ["failures_today", "summary_today"],
    actions: [{ label: "Open analytics", href: "/dashboard/analytics" }],
  };
};

const revenueDrop: Analysis = async (s, step) => {
  step("Comparing yesterday with the same weekday over the previous four weeks");
  const today = istToday();
  const y0 = daysAgo(1, today);
  const days = [1, 8, 15, 22, 29].map((n) => daysAgo(n, today));
  const rows = await prisma.$queryRaw<{ day: Date; attempts: bigint; captured: bigint; volume: bigint | null }[]>`
    SELECT date_trunc('day', p."createdAt" AT TIME ZONE 'Asia/Kolkata') AS day, COUNT(*) FILTER (WHERE ${FINAL}) AS attempts,
           COUNT(*) FILTER (WHERE ${SUCCESS}) AS captured, SUM(p.amount) FILTER (WHERE ${SUCCESS}) AS volume
    FROM "Payment" p WHERE ${base(s)} AND p."createdAt" >= ${days[4]!} AND p."createdAt" < ${today}
    GROUP BY 1`;
  const at = (d: Date) => rows.find((r) => r.day.toISOString().slice(0, 10) === new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10));
  const y = at(y0);
  const refs = days.slice(1).map(at).filter((r): r is NonNullable<typeof r> => Boolean(r));
  const avg = (k: "attempts" | "captured" | "volume") => refs.reduce((a, r) => a + Number(r[k] ?? 0), 0) / Math.max(refs.length, 1);
  const A1 = Number(y?.attempts ?? 0), C1 = Number(y?.captured ?? 0), V1 = Number(y?.volume ?? 0);
  const A0 = avg("attempts"), C0 = avg("captured"), V0 = avg("volume");
  step("Splitting the change into traffic, conversion and basket size");
  const total = Math.log(Math.max(V1, 1) / Math.max(V0, 1));
  const parts = {
    traffic: Math.log(Math.max(A1, 1) / Math.max(A0, 1)),
    conversion: Math.log(Math.max(C1 / Math.max(A1, 1), 1e-9) / Math.max(C0 / Math.max(A0, 1), 1e-9)),
    basket: Math.log(Math.max(V1 / Math.max(C1, 1), 1) / Math.max(V0 / Math.max(C0, 1), 1)),
  };
  const driver = (Object.entries(parts) as [keyof typeof parts, number][]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0]!;
  const change = V0 ? V1 / V0 - 1 : 0;
  const words = { traffic: "fewer checkout attempts", conversion: "a lower share of attempts succeeding", basket: "smaller baskets" };
  const wordsUp = { traffic: "more checkout attempts", conversion: "more attempts succeeding", basket: "bigger baskets" };
  const series = await dailyVolume(s, 14);
  const text = change < -0.02
    ? `Yesterday's volume was ${inr(V1)}, ${pct(-change)} below the ${inr(V0)} a typical ${new Date(y0.getTime() + 330 * 60_000).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" })} brings. Most of the gap is ${words[driver[0]]} (${(driver[1] * 100).toFixed(1)}% in log terms of ${(total * 100).toFixed(1)}%).`
    : `Revenue did not drop: yesterday's ${inr(V1)} is ${change >= 0 ? `${pct(change)} above` : `within ${pct(-change)} of`} the same weekday's recent average (${inr(V0)}), driven mostly by ${(driver[1] >= 0 ? wordsUp : words)[driver[0]]}.`;
  return {
    intent: "revenue_drop", title: "Yesterday's revenue, decomposed",
    blocks: [
      { type: "text", text },
      { type: "metrics", items: [
        { label: "Checkout attempts", value: A1, format: "int", delta: A0 ? A1 / A0 - 1 : null, good: "up" },
        { label: "Success rate", value: A1 ? C1 / A1 : 0, format: "pct", delta: A1 && A0 ? C1 / A1 - C0 / A0 : null, good: "up" },
        { label: "Average basket", value: C1 ? V1 / C1 : 0, format: "inr", delta: C1 && C0 ? V1 / C1 / (V0 / C0) - 1 : null, good: "up" },
      ] },
      { type: "chart", kind: "bar", title: "Daily volume, last 14 days", format: "inr", x: series.map((d) => d.date.slice(5)), series: [{ name: "Volume", values: series.map((d) => d.volume) }] },
      { type: "evidence", model: "log decomposition", detail: "ln(volume ratio) = ln(attempts ratio) + ln(success-rate ratio) + ln(basket ratio): the three parts add up exactly." },
    ],
    references: [], followups: ["forecast", "failures_today"], actions: [{ label: "Compare periods in analytics", href: "/dashboard/analytics" }],
  };
};

const forecastVolume: Analysis = async (s, step) => {
  step("Loading a year of daily captured volume");
  const history = await dailyVolume(s, 365);
  step("Fitting the forecaster and backtesting it on the last 28 days");
  const f = await mlPost<{ points: { date: string; forecast: number; lo: number; hi: number }[]; total: { forecast: number; lo: number; hi: number }; previous_total: number; backtest: { mape: number }; growth_per_year: number; method: string }>("/v1/forecast", { history, horizon: 30 }, 15_000);
  if (!f) {
    return { intent: "forecast", title: "Next 30 days", blocks: [{ type: "text", text: "The forecasting model is offline right now, so there is no forecast to show. The ML service health is on the API status pill." }], references: [], followups: [], actions: [] };
  }
  const recent = history.slice(-45);
  const x = [...recent.map((d) => d.date.slice(5)), ...f.points.map((p) => p.date.slice(5))];
  const pad = (n: number) => Array.from({ length: n }, () => 0);
  return {
    intent: "forecast", title: "Payment volume, next 30 days",
    blocks: [
      { type: "text", text: `Expect about ${inr(f.total.forecast)} over the next 30 days (80% interval ${inr(f.total.lo)} – ${inr(f.total.hi)}), against ${inr(f.previous_total)} in the last 30. The model's underlying growth trend is ${pct(f.growth_per_year, 0)} a year; on the last four weeks it was off by ${pct(f.backtest.mape)} per day on average.` },
      { type: "metrics", items: [
        { label: "Forecast, next 30 days", value: f.total.forecast, format: "inr", delta: f.previous_total ? f.total.forecast / f.previous_total - 1 : null, good: "up" },
        { label: "Backtest error (MAPE)", value: f.backtest.mape, format: "pct" },
        { label: "Trend growth / year", value: f.growth_per_year, format: "pct" },
      ] },
      { type: "chart", kind: "area", title: "Daily volume: actual and forecast", format: "inr", x, series: [
        { name: "Actual", values: [...recent.map((d) => d.volume), ...pad(f.points.length)] },
        { name: "Forecast", values: [...pad(recent.length), ...f.points.map((p) => p.forecast)] },
      ], band: { lo: [...pad(recent.length), ...f.points.map((p) => p.lo)], hi: [...pad(recent.length), ...f.points.map((p) => p.hi)] } },
      { type: "evidence", model: "ridge regression · ML service", detail: f.method },
    ],
    references: [], followups: ["revenue_drop", "summary_today"], actions: [{ label: "Open analytics", href: "/dashboard/analytics" }],
  };
};

const unusualPatterns: Analysis = async (s, step) => {
  step("Scoring the last 7 days of payments with the Isolation Forest");
  const recent = await prisma.payment.findMany({ where: { ...s, createdAt: { gte: daysAgo(7) } }, select: { id: true, metadata: true }, orderBy: { createdAt: "desc" }, take: 5000 });
  const rows = recent.flatMap((p) => {
    const f = (p.metadata as { features?: Record<string, number> } | null)?.features;
    return f ? [{ id: p.id, features: f }] : [];
  });
  const out = rows.length ? await mlPost<{ items: { id: string; percentile: number; why: { label: string; value: number; typical: number; z: number }[] }[]; model_version: string }>("/v1/anomalies/payments", { rows, top: 8 }) : null;
  step("Checking for device bursts and failing segments");
  const bursts = await prisma.$queryRaw<{ device: string; n: bigint; amount: bigint }[]>`
    SELECT p."deviceId" AS device, COUNT(*) AS n, SUM(p.amount) AS amount FROM "Payment" p
    WHERE ${base(s)} AND p."createdAt" >= ${daysAgo(7)} AND p."deviceVelocity" >= 2 AND p."deviceId" <> 'dev_DASHBOARD'
    GROUP BY 1 ORDER BY 2 DESC LIMIT 5`;
  const f = await failureSegments(s);
  const flagged = f.segments?.filter((x) => x.anomalous) ?? [];
  const blocks: Block[] = [];
  const lines: string[] = [];
  if (out?.items.length) lines.push(`${out.items.length} payments sit in the top 1% least typical of your book; the most unusual is ${out.items[0]!.id} (${out.items[0]!.why.map((w) => w.label.toLowerCase()).join(", ") || "an unusual mix of features"}).`);
  if (bursts.length) lines.push(`${bursts.length} devices made bursts of payments within an hour this week — the largest, ${bursts[0]!.device}, made ${bursts[0]!.n} payments worth ${inr(Number(bursts[0]!.amount))}. Rapid repeat attempts from one device are the fraud ring's signature.`);
  if (flagged.length) lines.push(`Separately, ${flagged.map((x) => x.label).join(" and ")} ${flagged.length > 1 ? "are" : "is"} failing far above normal today.`);
  blocks.push({ type: "text", text: lines.join(" ") || "Nothing in the last 7 days stands out from the book." });
  if (out?.items.length) {
    const details = await paymentRows(out.items.map((i) => i.id));
    blocks.push({ type: "payments", title: "Least typical payments (Isolation Forest percentile)", rows: details.map((d) => {
      const item = out.items.find((i) => i.id === d.id)!;
      return { ...d, note: `${item.percentile.toFixed(1)} pct · ` + (item.why.map((w) => `${w.label} (${w.value} vs ${w.typical})`).join(", ") || "combination of features") };
    }) });
  }
  if (bursts.length) blocks.push({ type: "table", title: "Device bursts (≥2 payments in an hour)", columns: [{ key: "device", label: "Device", format: "text" }, { key: "payments", label: "Payments", format: "int" }, { key: "amount", label: "Value", format: "inr" }], rows: bursts.map((b) => ({ device: b.device, payments: Number(b.n), amount: Number(b.amount) })) });
  blocks.push({ type: "evidence", model: out?.model_version ?? "ML offline", detail: "Isolation Forest: payments that take few random splits to isolate are unlike the rest. A percentile of 99.9 means fewer than 1 in 1,000 payments are stranger." });
  return { intent: "unusual_patterns", title: "Unusual patterns, last 7 days", blocks, references: out?.items.map((i) => i.id) ?? [], followups: ["highest_risk", "failures_today"], actions: [{ label: "Open Fraud & Risk", href: "/dashboard/risk" }] };
};

const summaryToday: Analysis = async (s, step) => {
  step("Comparing today so far with the same hours last week");
  const today = istToday();
  const elapsed = Date.now() - today.getTime();
  const lastWeek = daysAgo(7, today);
  const window = async (from: Date) => {
    const [k] = await prisma.$queryRaw<{ volume: bigint | null; captured: bigint; final: bigint; p50: number | null; blocked: bigint }[]>`
      SELECT SUM(p.amount) FILTER (WHERE ${SUCCESS}) AS volume, COUNT(*) FILTER (WHERE ${SUCCESS}) AS captured, COUNT(*) FILTER (WHERE ${FINAL}) AS final,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY p."latencyMs") AS p50, COUNT(*) FILTER (WHERE p."failureReason" LIKE 'Blocked%') AS blocked
      FROM "Payment" p WHERE ${base(s)} AND p."createdAt" >= ${from} AND p."createdAt" < ${new Date(from.getTime() + elapsed)}`;
    return { volume: Number(k?.volume ?? 0), captured: Number(k?.captured ?? 0), success: Number(k?.final) ? Number(k!.captured) / Number(k!.final) : 0, p50: Math.round(k?.p50 ?? 0), blocked: Number(k?.blocked ?? 0) };
  };
  const [t, w] = await Promise.all([window(today), window(lastWeek)]);
  step("Checking segments and the risk queue");
  const [f, pending, methods] = await Promise.all([
    failureSegments(s),
    prisma.riskAssessment.count({ where: { decision: "REVIEW", reviewedAt: null, payment: s } }),
    methodBreakdown(s, today, new Date()),
  ]);
  const flagged = f.segments?.filter((x) => x.anomalous) ?? [];
  const topMethod = [...methods].sort((a, b) => b.volume - a.volume)[0];
  const change = w.volume ? t.volume / w.volume - 1 : 0;
  const hhmm = new Date(Date.now() + 330 * 60_000).toISOString().slice(11, 16);
  return {
    intent: "summary_today", title: `Today so far (to ${hhmm} IST)`,
    blocks: [
      { type: "text", text: `You've processed ${inr(t.volume)} across ${t.captured.toLocaleString("en-IN")} payments — ${change >= 0 ? `${pct(change)} ahead of` : `${pct(-change)} behind`} the same hours last week. ` +
        `Success rate is ${pct(t.success, 2)} (${pp(t.success - w.success)} week on week) at a median ${t.p50} ms. ` +
        (topMethod ? `${METHOD_NAME[topMethod.method]} carries the most volume. ` : "") +
        (flagged.length ? `Watch ${flagged.map((x) => x.label).join(", ")}: failing well above normal. ` : "No payment segment is failing abnormally. ") +
        `The risk engine blocked ${t.blocked} attempt${t.blocked === 1 ? "" : "s"}${pending ? `, and ${pending} held payments await review.` : "."}` },
      { type: "metrics", items: [
        { label: "Volume", value: t.volume, format: "inr", delta: w.volume ? change : null, good: "up" },
        { label: "Payments", value: t.captured, format: "int", delta: w.captured ? t.captured / w.captured - 1 : null, good: "up" },
        { label: "Success rate", value: t.success, format: "pct", delta: t.success - w.success, good: "up" },
        { label: "Median latency", value: t.p50, format: "ms", delta: w.p50 ? t.p50 / w.p50 - 1 : null, good: "down" },
      ] },
      { type: "evidence", model: "SQL + segment test", detail: "Compared with the same clock window seven days ago, so the time of day does not bias the comparison." },
    ],
    references: [], followups: flagged.length ? ["failures_today", "highest_risk"] : ["forecast", "best_method"],
    actions: [{ label: "Open the overview", href: "/dashboard" }],
  };
};

const customerSegments: Analysis = async (s, step) => {
  step("Computing recency, frequency and spend for every paying customer");
  step("Clustering customers with k-means");
  const seg = await segmentation(s);
  if (!seg) return { intent: "customer_segments", title: "Customer segments", blocks: [{ type: "text", text: "The segmentation model is offline right now." }], references: [], followups: [], actions: [] };
  const segs = seg.result.segments;
  const champions = segs.find((x) => x.name === "Champions");
  const total = segs.reduce((a, x) => a + x.total_monetary, 0);
  const ids = seg.result.assignments.filter((a) => a.segment === "Champions").slice(0, 200).map((a) => a.id);
  const top = await prisma.customer.findMany({ where: { id: { in: ids } }, take: 5, select: { id: true, name: true, city: true } });
  return {
    intent: "customer_segments", title: "Who your customers are",
    blocks: [
      { type: "text", text: champions ? `${champions.customers.toLocaleString("en-IN")} customers are Champions — recent, frequent and high-spending — and they account for ${pct(champions.total_monetary / Math.max(total, 1))} of all spend. ${segs.find((x) => x.name === "Dormant")?.customers.toLocaleString("en-IN") ?? 0} customers have gone dormant; a win-back payment link is the cheapest lever there.` : "Segments computed." },
      { type: "table", title: "Segments", columns: [
        { key: "name", label: "Segment", format: "text" }, { key: "customers", label: "Customers", format: "int" }, { key: "recency", label: "Last paid (median days)", format: "int" },
        { key: "frequency", label: "Payments (median)", format: "int" }, { key: "spend", label: "Total spend", format: "inr" },
      ], rows: segs.map((x) => ({ name: x.name, customers: x.customers, recency: Math.round(x.median_recency_days), frequency: x.median_frequency, spend: x.total_monetary })) },
      { type: "chart", kind: "bar", title: "Share of spend by segment", format: "pct", x: segs.map((x) => x.name), series: [{ name: "Share of spend", values: segs.map((x) => x.total_monetary / Math.max(total, 1)) }] },
      { type: "table", title: "A few Champions", columns: [{ key: "name", label: "Customer", format: "text" }, { key: "city", label: "City", format: "text" }, { key: "id", label: "ID", format: "text" }], rows: top.map((c) => ({ name: c.name, city: c.city, id: c.id })) },
      { type: "evidence", model: "k-means (k=5) · ML service", detail: "Clusters are named by where their centre sits on recency, frequency and spend combined, so names stay stable as data shifts." },
    ],
    references: [], followups: ["summary_today", "forecast"], actions: [{ label: "Open customers", href: "/dashboard/customers" }],
  };
};

export const ANALYSES: Record<Intent, Analysis> = {
  failures_today: failuresToday, highest_risk: highestRisk, best_method: bestMethod, revenue_drop: revenueDrop,
  forecast: forecastVolume, unusual_patterns: unusualPatterns, summary_today: summaryToday, customer_segments: customerSegments,
};

