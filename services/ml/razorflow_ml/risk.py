"""Chargeback risk: a gradient-boosted classifier, calibrated, explained per payment,
and measured against the rules scorer it replaces on a time-based holdout."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.inspection import permutation_importance
from sklearn.metrics import average_precision_score, roc_auc_score

from .data import TrainingSet
from .features import BLOCK_AT, FEATURE_LABELS, FEATURE_NAMES, NEUTRAL, REVIEW_AT


@dataclass
class RiskModel:
    model: CalibratedClassifierCV
    version: str
    neutral: np.ndarray  # per-feature "ordinary" value used for explanations

    def probability(self, X: np.ndarray) -> np.ndarray:
        return self.model.predict_proba(X)[:, 1]

    def score(self, X: np.ndarray) -> np.ndarray:
        """0–100: the calibrated chance of a chargeback, in percent."""
        return np.clip(np.rint(self.probability(X) * 100), 0, 100).astype(int)

    def explain(self, X: np.ndarray, top: int = 4) -> list[list[dict]]:
        """Occlusion: how far each feature moves the score versus an ordinary value.

        For every row and feature, replace the feature with its neutral value and
        rescore; the drop is that feature's contribution, in score points.
        """
        base = self.probability(X)
        contrib = np.zeros_like(X)
        for j in range(X.shape[1]):
            Xj = X.copy()
            Xj[:, j] = self.neutral[j]
            contrib[:, j] = base - self.probability(Xj)
        out = []
        for row in contrib:
            order = np.argsort(-row)
            reasons = [
                {"feature": FEATURE_NAMES[j], "label": FEATURE_LABELS[FEATURE_NAMES[j]], "contribution": round(float(row[j]) * 100, 1)}
                for j in order[:top]
                if row[j] * 100 >= 0.5
            ]
            out.append(reasons)
        return out


def train(ts: TrainingSet, version: str | None = None) -> RiskModel:
    if ts.y.sum() < 20:
        raise ValueError(f"only {int(ts.y.sum())} chargebacks in the training slice; need at least 20")
    booster = HistGradientBoostingClassifier(
        max_iter=250, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=40, l2_regularization=1.0, random_state=0,
    )
    # Sigmoid (Platt) calibration: isotonic overfits with a few hundred positives.
    model = CalibratedClassifierCV(booster, method="sigmoid", cv=3)
    model.fit(ts.X, ts.y)
    neutral = np.median(ts.X, axis=0)
    for name, value in NEUTRAL.items():
        neutral[FEATURE_NAMES.index(name)] = value
    stamp = datetime.now(timezone.utc).strftime("%Y.%m.%d")
    return RiskModel(model=model, version=version or f"gbm-{stamp}", neutral=neutral)


def _at_threshold(score: np.ndarray, y: np.ndarray, amount: np.ndarray, threshold: int) -> dict:
    flagged = score >= threshold
    tp = int((flagged & (y == 1)).sum())
    return {
        "threshold": threshold,
        "flagged": int(flagged.sum()),
        "flagged_rate": float(flagged.mean()),
        "precision": tp / int(flagged.sum()) if flagged.any() else None,
        "recall": tp / int(y.sum()) if y.any() else None,
        "chargeback_value_caught": float(amount[flagged & (y == 1)].sum()),
        "good_payments_flagged": int((flagged & (y == 0)).sum()),
    }


def evaluate(m: RiskModel, holdout: TrainingSet) -> dict:
    p = m.probability(holdout.X)
    s = m.score(holdout.X)
    y = holdout.y
    rules = holdout.rules_score
    # A fair head-to-head: let the model flag exactly as many payments as the rules did.
    n_rules_flagged = int((rules >= REVIEW_AT).sum())
    k = max(n_rules_flagged, 1)
    top_k = np.argsort(-p)[:k]
    matched = np.zeros(len(p), dtype=bool)
    matched[top_k] = True
    # Fixed review budgets: if ops can look at 0.5% / 1% / 2% of payments, which scorer
    # puts more chargebacks in front of them? Rules scores tie a lot; ties break randomly.
    jitter = np.random.default_rng(0).random(len(rules)) * 1e-3
    budgets = []
    for share in (0.005, 0.01, 0.02):
        n = max(1, int(round(share * len(y))))
        by_model = np.argsort(-p)[:n]
        by_rules = np.argsort(-(rules + jitter))[:n]
        budgets.append({
            "share": share, "payments": n,
            "model_recall": float(y[by_model].sum() / max(y.sum(), 1)),
            "rules_recall": float(y[by_rules].sum() / max(y.sum(), 1)),
            "model_value_caught": float(holdout.amount[by_model][y[by_model] == 1].sum()),
            "rules_value_caught": float(holdout.amount[by_rules][y[by_rules] == 1].sum()),
        })
    imp = permutation_importance(m.model, holdout.X, y, scoring="average_precision", n_repeats=5, random_state=0)
    return {
        "holdout_rows": int(len(y)),
        "holdout_chargebacks": int(y.sum()),
        "base_rate": float(y.mean()),
        "model": {
            "roc_auc": float(roc_auc_score(y, p)),
            "pr_auc": float(average_precision_score(y, p)),
            "review": _at_threshold(s, y, holdout.amount, REVIEW_AT),
            "block": _at_threshold(s, y, holdout.amount, BLOCK_AT),
        },
        "rules": {
            "roc_auc": float(roc_auc_score(y, rules)),
            "pr_auc": float(average_precision_score(y, rules)),
            "review": _at_threshold(rules, y, holdout.amount, REVIEW_AT),
            "block": _at_threshold(rules, y, holdout.amount, BLOCK_AT),
        },
        "budgets": budgets,
        "same_review_budget": {
            "payments_flagged": k,
            "rules_recall": float(((rules >= REVIEW_AT) & (y == 1)).sum() / max(y.sum(), 1)),
            "model_recall": float((matched & (y == 1)).sum() / max(y.sum(), 1)),
        },
        "importance": sorted(
            ({"feature": f, "label": FEATURE_LABELS[f], "drop_in_pr_auc": float(v)} for f, v in zip(FEATURE_NAMES, imp.importances_mean)),
            key=lambda d: -d["drop_in_pr_auc"],
        ),
        "calibration": _calibration(p, y),
    }


def _calibration(p: np.ndarray, y: np.ndarray, bins: int = 8) -> list[dict]:
    """Predicted vs observed chargeback rate by score decile — is a 30 really 30%?"""
    order = np.argsort(p)
    out = []
    for chunk in np.array_split(order, bins):
        if len(chunk):
            out.append({"predicted": float(p[chunk].mean()), "observed": float(y[chunk].mean()), "n": int(len(chunk))})
    return out
