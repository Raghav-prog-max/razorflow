"""Payment-volume forecast: a regularised regression on log volume with trend,
weekday and festive-season terms, prediction intervals from bootstrapped
residuals, and an honest backtest on the last four weeks."""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np
from sklearn.linear_model import Ridge


def _festive(d: date) -> float:
    # Navratri through Diwali: the gifting season this merchant's history shows.
    return 1.0 if (d.month == 10 and d.day >= 15) or (d.month == 11 and d.day <= 10) else 0.0


def _design(days: list[date], t0: date) -> np.ndarray:
    rows = []
    for d in days:
        t = (d - t0).days
        weekday = [1.0 if d.weekday() == k else 0.0 for k in range(6)]  # Sunday is the baseline
        rows.append([t / 365, *weekday, _festive(d)])
    return np.array(rows)


def _fit(days: list[date], y: np.ndarray):
    model = Ridge(alpha=1.0).fit(_design(days, days[0]), np.log1p(y))
    resid = np.log1p(y) - model.predict(_design(days, days[0]))
    return model, resid


def forecast(history: list[dict], horizon: int = 30, window: int = 180, draws: int = 1000) -> dict:
    """history: [{"date": "YYYY-MM-DD", "volume": paise}], oldest first, one row per day."""
    if len(history) < 42:
        raise ValueError("need at least six weeks of daily history")
    days = [date.fromisoformat(h["date"]) for h in history][-window:]
    y = np.array([float(h["volume"]) for h in history])[-window:]

    # Backtest: refit without the last 28 days, forecast them, compare.
    bt_model, _ = _fit(days[:-28], y[:-28])
    bt_pred = np.expm1(bt_model.predict(_design(days[-28:], days[0])))
    actual = y[-28:]
    mape = float(np.mean(np.abs(bt_pred - actual) / np.maximum(actual, 1)))

    model, resid = _fit(days, y)
    future = [days[-1] + timedelta(days=i) for i in range(1, horizon + 1)]
    mean_log = model.predict(_design(future, days[0]))
    rng = np.random.default_rng(0)
    sims = np.expm1(mean_log[None, :] + rng.choice(resid, size=(draws, horizon)))
    totals = sims.sum(axis=1)
    coef = dict(zip(["trend_per_year", "mon", "tue", "wed", "thu", "fri", "sat", "festive"], model.coef_.tolist()))
    return {
        "points": [
            {"date": d.isoformat(), "forecast": float(np.expm1(m)), "lo": float(np.percentile(sims[:, i], 10)), "hi": float(np.percentile(sims[:, i], 90))}
            for i, (d, m) in enumerate(zip(future, mean_log))
        ],
        "total": {"forecast": float(np.median(totals)), "lo": float(np.percentile(totals, 10)), "hi": float(np.percentile(totals, 90))},
        "previous_total": float(y[-horizon:].sum()),
        "backtest": {"days": 28, "mape": mape},
        "growth_per_year": float(np.expm1(coef["trend_per_year"])),
        "method": "ridge regression on log daily volume (trend + weekday + festive), 80% interval from 1,000 bootstrapped residual paths",
    }
