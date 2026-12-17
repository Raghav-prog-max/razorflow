import { Router } from "express";
import { z } from "zod";
import { requirePermission, scope } from "../../middleware/auth.ts";
import { input, validate } from "../../middleware/validate.ts";
import { log } from "../../lib/logger.ts";
import { mlPost } from "../../ml/client.ts";
import { ANALYSES } from "./analyses.ts";
import { insights } from "./insights.ts";
import { INTENTS, type Intent } from "./types.ts";

export const intelligenceRoutes = Router();
intelligenceRoutes.use(requirePermission("analytics:read"));

intelligenceRoutes.get("/insights", async (req, res) => {
  res.json({ data: await insights(scope(req)) });
});

intelligenceRoutes.get("/questions", (_req, res) => {
  res.json({ data: Object.entries(INTENTS).map(([id, text]) => ({ id, text })) });
});

/** Used only when the ML service is down: a crude keyword router, labelled as such. */
function keywordRoute(text: string): Intent | null {
  const t = text.toLowerCase();
  const rules: [Intent, RegExp][] = [
    ["failures_today", /fail|declin|error/], ["highest_risk", /risk|fraud|suspicious/], ["best_method", /method|upi|card|best/],
    ["revenue_drop", /drop|down|dip|fell|revenue/], ["forecast", /forecast|predict|next month|projection/],
    ["unusual_patterns", /unusual|anomal|odd|outlier|strange/], ["summary_today", /summar|today|overview|how are we/],
    ["customer_segments", /customer|segment|loyal|churn/],
  ];
  return rules.find(([, re]) => re.test(t))?.[0] ?? null;
}

const askBody = z.object({
  intent: z.enum(Object.keys(INTENTS) as [Intent, ...Intent[]]).optional(),
  text: z.string().trim().min(2).max(300).optional(),
}).refine((b) => b.intent || b.text, "Ask a question or pick one.");

/**
 * Streams an answer as server-sent events: how the question was routed, each
 * analysis step as it starts, then the answer's blocks. The steps are real — they
 * are emitted as the queries and model calls run.
 */
intelligenceRoutes.post("/ask", validate("body", askBody), async (req, res) => {
  const body = input<z.infer<typeof askBody>>(res, "body");
  const started = Date.now();
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  try {
    let intent: Intent | null = body.intent ?? null;
    if (!intent && body.text) {
      const routed = await mlPost<{ intent: Intent | null; confidence: number; alternatives: { intent: Intent; confidence: number }[] }>("/v1/intent", { text: body.text }, 2000);
      if (routed) {
        intent = routed.intent;
        send("route", { intent, confidence: routed.confidence, via: "intent classifier (TF-IDF + logistic regression)", alternatives: routed.alternatives });
      } else {
        intent = keywordRoute(body.text);
        send("route", { intent, confidence: null, via: "keyword fallback (ML offline)" });
      }
    } else {
      send("route", { intent, confidence: 1, via: "selected" });
    }
    if (!intent) {
      send("answer", { intent: null, title: "I can't answer that one yet", blocks: [{ type: "text", text: "Flow answers questions it has a tested analysis for. Try one of these instead." }], references: [], followups: Object.keys(INTENTS), actions: [] });
      send("done", { ms: Date.now() - started });
      return res.end();
    }
    const answer = await ANALYSES[intent](scope(req), (label) => send("step", { label, at: Date.now() - started }));
    send("answer", answer);
    send("done", { ms: Date.now() - started });
  } catch (err) {
    log.error("flow analysis failed", { id: req.id, err: err instanceof Error ? err.stack : String(err) });
    send("error", { message: "That analysis failed. The request id is in the response headers.", request_id: req.id });
  }
  res.end();
});
