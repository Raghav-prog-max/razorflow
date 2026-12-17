"""Behavioural tests on synthetic data with a known answer: each model must find
the signal that was planted, and say nothing where there is none."""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pytest

from razorflow_ml.anomaly import segment_anomalies, train_outliers
from razorflow_ml.data import TrainingSet, time_split
from razorflow_ml.features import FEATURE_NAMES
from razorflow_ml.forecast import forecast
from razorflow_ml.intent import classify, train_intents
from razorflow_ml.risk import evaluate, train
from razorflow_ml.segments import segment

ROOT = Path(__file__).resolve().parents[1]


def synthetic(n: int = 12_000, seed: int = 0) -> TrainingSet:
    """Fraud = new account + new device + card; legitimate first-timers share all but the card."""
    rng = np.random.default_rng(seed)
    X = np.zeros((n, len(FEATURE_NAMES)))
    col = {f: i for i, f in enumerate(FEATURE_NAMES)}
    X[:, col["amount_log"]] = rng.normal(3.4, 0.3, n)
    X[:, col["new_device"]] = rng.random(n) < 0.1
    X[:, col["is_card"]] = rng.random(n) < 0.25
    X[:, col["is_upi"]] = (X[:, col["is_card"]] == 0) & (rng.random(n) < 0.8)
    X[:, col["customer_tenure_days"]] = rng.integers(1, 700, n)
    X[:, col["customer_prior_payments"]] = rng.integers(0, 20, n)
    X[:, col["amount_vs_customer_avg"]] = 1
    # Legitimate first-time buyers: new account, new device — the rules cannot tell them apart.
    first_timers = rng.random(n) < 0.08
    X[first_timers, col["customer_tenure_days"]] = 0
    X[first_timers, col["customer_prior_payments"]] = 0
    X[first_timers, col["new_device"]] = 1
    fraud = rng.random(n) < 0.012
    X[fraud, col["new_device"]] = 1
    X[fraud, col["is_card"]] = 1
    X[fraud, col["is_upi"]] = 0
    X[fraud, col["customer_tenure_days"]] = 0
    X[fraud, col["customer_prior_payments"]] = 0
    y = ((fraud & (rng.random(n) < 0.8)) | (rng.random(n) < 0.001)).astype(int)
    rules = 4 + 14 * X[:, col["new_device"]] + 8 * (X[:, col["customer_tenure_days"]] < 2)
    created = np.datetime64("2026-01-01") + (np.arange(n) * 40).astype("timedelta64[m]")
    return TrainingSet([f"pay_{i}" for i in range(n)], created.astype("datetime64[ms]"), X, rules.astype(float), np.full(n, 300000.0), y, np.ones(n, dtype=bool))


def test_risk_model_beats_rules_and_explains_itself():
    ts = synthetic()
    tr, ho = time_split(ts)
    model = train(tr, "test")
    metrics = evaluate(model, ho)
    assert metrics["model"]["pr_auc"] > metrics["rules"]["pr_auc"]
    assert metrics["model"]["roc_auc"] > 0.85
    fraud_like = ho.X[(ho.X[:, FEATURE_NAMES.index("customer_tenure_days")] == 0) & (ho.X[:, FEATURE_NAMES.index("is_card")] == 1)][:5]
    reasons = model.explain(fraud_like)
    named = {r["feature"] for row in reasons for r in row}
    assert named & {"customer_tenure_days", "customer_prior_payments", "new_device", "is_card"}
    scores = model.score(ho.X)
    assert scores.min() >= 0 and scores.max() <= 100


def test_time_split_never_trains_on_the_future():
    ts = synthetic(2000)
    tr, ho = time_split(ts)
    assert tr.created_at.max() <= ho.created_at.min()


def test_outlier_model_ranks_planted_outliers_first():
    rng = np.random.default_rng(1)
    X = rng.normal(0, 1, (3000, len(FEATURE_NAMES)))
    model = train_outliers(X, "t")
    odd = np.full((1, len(FEATURE_NAMES)), 8.0)
    assert model.score(odd)[0] > 99
    assert model.why(odd[0])


def test_segment_detector_flags_only_the_broken_segment():
    segments = [{"key": f"UPI:{b}", "baseline_attempts": 5000, "baseline_failures": 60, "current_attempts": 300, "current_failures": 4} for b in "ABCDEFG"]
    segments.append({"key": "UPI:SBI", "baseline_attempts": 5000, "baseline_failures": 60, "current_attempts": 300, "current_failures": 40})
    out = segment_anomalies(segments)
    flagged = [s["key"] for s in out if s["anomalous"]]
    assert flagged == ["UPI:SBI"]


def test_forecast_recovers_trend_and_weekly_shape():
    start = date(2026, 1, 1)
    hist = []
    for i in range(200):
        d = start + timedelta(days=i)
        hist.append({"date": d.isoformat(), "volume": 1e7 * (1 + i / 400) * (1.3 if d.weekday() >= 5 else 1.0)})
    out = forecast(hist, 30)
    assert out["backtest"]["mape"] < 0.05
    assert out["total"]["lo"] <= out["total"]["forecast"] <= out["total"]["hi"]
    weekend = [p["forecast"] for p in out["points"] if date.fromisoformat(p["date"]).weekday() >= 5]
    weekday = [p["forecast"] for p in out["points"] if date.fromisoformat(p["date"]).weekday() < 5]
    assert np.mean(weekend) > np.mean(weekday) * 1.15


def test_segments_name_the_best_customers_champions():
    rng = np.random.default_rng(2)
    customers = [{"id": f"c{i}", "recency_days": float(rng.integers(100, 300)), "frequency": 1, "monetary": 100000} for i in range(200)]
    customers += [{"id": f"vip{i}", "recency_days": 2.0, "frequency": 40, "monetary": 9_000_000} for i in range(30)]
    out = segment(customers)
    vip = {a["segment"] for a in out["assignments"] if a["id"].startswith("vip")}
    assert vip == {"Champions"}


@pytest.mark.parametrize(
    "text, intent",
    [
        ("why are so many payments failing today?", "failures_today"),
        ("show me the riskiest transactions", "highest_risk"),
        ("is UPI better than card?", "best_method"),
        ("what will volume be next month", "forecast"),
    ],
)
def test_intent_routing(text, intent):
    model = train_intents()
    assert classify(model, text)["intent"] == intent


def test_intent_declines_nonsense():
    assert classify(train_intents(), "purple elephants dancing")["intent"] is None
