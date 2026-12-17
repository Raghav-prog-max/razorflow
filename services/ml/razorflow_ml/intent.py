"""Routes a typed question to one of Flow's analyses: TF-IDF + logistic regression,
trained at start-up on example phrasings. Below the confidence floor it says it
does not know rather than guessing — the console then offers the menu instead."""

from __future__ import annotations

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline, make_pipeline

EXAMPLES: dict[str, list[str]] = {
    "failures_today": [
        "why did payment failures increase today", "why are payments failing", "what is causing failures",
        "failure rate went up", "why so many failed payments", "explain today's declines", "which bank is failing",
        "upi failures spike", "success rate dropped today", "why are transactions declining",
    ],
    "highest_risk": [
        "show me my highest risk transactions", "riskiest payments", "which payments look fraudulent",
        "show high risk payments", "fraud suspects", "payments with the highest risk score", "top risky transactions",
        "what should I review for fraud", "suspicious payments today",
    ],
    "best_method": [
        "which payment method performs best", "best payment method", "compare upi vs card", "which method has the highest success rate",
        "card or upi which is better", "payment method performance", "where do payments succeed most", "method success rates",
    ],
    "revenue_drop": [
        "why did revenue drop yesterday", "why is revenue down", "revenue fell", "sales dropped yesterday",
        "explain the dip in volume", "why was yesterday slow", "volume decreased", "gmv went down",
    ],
    "forecast": [
        "predict next month's payment volume", "forecast volume", "how much will we process next month",
        "projected revenue", "what will next month look like", "volume prediction", "expected gmv next 30 days", "forecast sales",
    ],
    "unusual_patterns": [
        "find unusual transaction patterns", "anomalies", "anything odd in my payments", "outliers",
        "unusual activity", "strange transactions", "detect anomalies", "what looks abnormal",
    ],
    "summary_today": [
        "summarize today's business performance", "how is today going", "today's summary", "daily summary",
        "give me an overview of today", "how are we doing", "business update", "what happened today",
    ],
    "customer_segments": [
        "segment my customers", "who are my best customers", "customer segments", "which customers are at risk of churning",
        "loyal customers", "group customers by value", "dormant customers", "rfm analysis",
    ],
}

FLOOR = 0.3


def train_intents() -> Pipeline:
    texts = [t for ex in EXAMPLES.values() for t in ex]
    labels = [k for k, ex in EXAMPLES.items() for _ in ex]
    try:
        clf = LogisticRegression(alpha=1 / 8, max_iter=2000)  # scikit-learn >= 1.10
    except TypeError:
        clf = LogisticRegression(C=8.0, max_iter=2000)
    model = make_pipeline(TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, analyzer="word"), clf)
    return model.fit(texts, labels)


def classify(model: Pipeline, text: str) -> dict:
    probs = model.predict_proba([text.lower()])[0]
    classes = list(model.classes_)
    ranked = sorted(zip(classes, probs), key=lambda x: -x[1])
    best, confidence = ranked[0]
    return {
        "intent": best if confidence >= FLOOR else None,
        "confidence": float(confidence),
        "alternatives": [{"intent": c, "confidence": float(p)} for c, p in ranked[1:3]],
    }
