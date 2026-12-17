"""Two kinds of "unusual":

* payments that look unlike the book (Isolation Forest over the risk features), and
* segments — method × bank — whose failure rate today is out of line with their own
  history (an exact binomial test, with Benjamini–Hochberg across segments).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.stats import binom
from sklearn.ensemble import IsolationForest

from .features import FEATURE_LABELS, FEATURE_NAMES


@dataclass
class OutlierModel:
    forest: IsolationForest
    reference: np.ndarray  # sorted anomaly scores of the training book
    median: np.ndarray
    spread: np.ndarray  # robust scale per feature (IQR, floored)
    version: str

    def score(self, X: np.ndarray) -> np.ndarray:
        """Percentile of each row's anomaly score within the training book (0–100)."""
        raw = -self.forest.score_samples(X)
        return 100 * np.searchsorted(self.reference, raw) / len(self.reference)

    def why(self, x: np.ndarray, top: int = 3) -> list[dict]:
        z = (x - self.median) / self.spread
        order = np.argsort(-np.abs(z))[:top]
        return [
            {"feature": FEATURE_NAMES[j], "label": FEATURE_LABELS[FEATURE_NAMES[j]], "value": float(x[j]), "typical": float(self.median[j]), "z": round(float(z[j]), 1)}
            for j in order
            if abs(z[j]) >= 1.5
        ]


def train_outliers(X: np.ndarray, version: str) -> OutlierModel:
    forest = IsolationForest(n_estimators=200, max_samples=4096, random_state=0).fit(X)
    reference = np.sort(-forest.score_samples(X))
    q75, q25 = np.percentile(X, [75, 25], axis=0)
    spread = np.maximum(q75 - q25, np.maximum(X.std(axis=0) * 0.5, 0.25))
    return OutlierModel(forest, reference, np.median(X, axis=0), spread, version)


def segment_anomalies(segments: list[dict], alpha: float = 0.01) -> list[dict]:
    """Is each segment's current failure count surprising given its own baseline?

    Baseline rate uses a Beta(1, 1) prior so a segment with little history is not
    judged on a handful of attempts. One-sided: only *more* failures is an alert.
    """
    results = []
    for s in segments:
        a0, f0 = int(s["baseline_attempts"]), int(s["baseline_failures"])
        a1, f1 = int(s["current_attempts"]), int(s["current_failures"])
        if a1 == 0:
            continue
        rate0 = (f0 + 1) / (a0 + 2)
        p_value = float(binom.sf(f1 - 1, a1, rate0)) if f1 > 0 else 1.0
        results.append({
            "key": s["key"], "label": s.get("label", s["key"]), "baseline_rate": rate0, "current_rate": f1 / a1,
            "current_attempts": a1, "current_failures": f1, "expected_failures": rate0 * a1,
            "excess_failures": max(0.0, f1 - rate0 * a1), "lift": (f1 / a1) / rate0 if rate0 else None, "p_value": p_value,
        })
    # Benjamini–Hochberg: with dozens of segments, a few small p-values arise by chance.
    m = len(results)
    ranked = sorted(results, key=lambda r: r["p_value"])
    cutoff = 0.0
    for i, r in enumerate(ranked, start=1):
        if r["p_value"] <= alpha * i / m:
            cutoff = r["p_value"]
    for r in results:
        r["anomalous"] = r["p_value"] <= cutoff and r["current_rate"] > r["baseline_rate"]
    return sorted(results, key=lambda r: (not r["anomalous"], -r["excess_failures"]))
