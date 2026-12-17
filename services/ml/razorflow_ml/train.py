"""Train the risk and outlier models from the exported CSV and write the model card.

    python -m razorflow_ml.train [--data data/training.csv] [--out artifacts]
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np

from .anomaly import train_outliers
from .data import load, time_split
from .features import BLOCK_AT, FEATURE_NAMES, REVIEW_AT
from .risk import evaluate, train

ROOT = Path(__file__).resolve().parent.parent


def main(argv: list[str] | None = None) -> dict:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, default=ROOT / "data" / "training.csv")
    ap.add_argument("--out", type=Path, default=ROOT / "artifacts")
    args = ap.parse_args(argv)

    ts = load(args.data)
    train_set, holdout = time_split(ts)
    stamp = datetime.now(timezone.utc)
    version = f"gbm-{stamp:%Y.%m.%d}"

    # Measure on the holdout first, then refit on every mature row for serving.
    candidate = train(train_set, version)
    metrics = evaluate(candidate, holdout)
    serving = train(ts.subset(ts.mature), version)
    outliers = train_outliers(ts.X, f"iforest-{stamp:%Y.%m.%d}")

    args.out.mkdir(parents=True, exist_ok=True)
    joblib.dump(serving, args.out / "risk.joblib")
    joblib.dump(outliers, args.out / "outliers.joblib")

    card = {
        "risk": {
            "version": version,
            "trained_at": stamp.isoformat(),
            "algorithm": "HistGradientBoostingClassifier, Platt-calibrated (3-fold)",
            "label": "chargeback within 60 days of capture",
            "features": FEATURE_NAMES,
            "training": {
                "rows": int(ts.mature.sum()),
                "chargebacks": int(ts.y[ts.mature].sum()),
                "immature_rows_excluded": int((~ts.mature).sum()),
                "period": [str(ts.created_at.min())[:10], str(ts.created_at.max())[:10]],
            },
            "split": "time-based: trained on the oldest 75% of mature payments, evaluated on the newest 25%",
            "thresholds": {"review": REVIEW_AT, "block": BLOCK_AT},
            "evaluation": metrics,
            "caveats": [
                "Payments the rules blocked never reached a cardholder, so they have no label and are not in the data: "
                "the model learns only from what the rules let through.",
                "Chargebacks also arrive for non-fraud reasons; the label is noisier than 'fraud'.",
                "The score is a calibrated probability (0–100%). The rules score is points, not a probability; "
                "compare them by ranking (AUC, same review budget), not by raw value.",
            ],
        },
        "outliers": {
            "version": outliers.version,
            "algorithm": "IsolationForest (200 trees) over the risk features; score = percentile within the book",
            "rows": int(len(ts)),
        },
        "segments": {"algorithm": "k-means (k=5) on log recency, frequency and monetary value, fitted per request"},
        "forecast": {"algorithm": "ridge regression on log daily volume with trend, weekday and festive terms, fitted per request"},
        "anomalies": {"algorithm": "exact one-sided binomial test per method × bank against its own baseline, Benjamini–Hochberg at 1%"},
        "intent": {"algorithm": "TF-IDF (1–2 grams) + logistic regression over example phrasings, trained at start-up"},
    }
    (args.out / "model_card.json").write_text(json.dumps(card, indent=2))

    m, r = metrics["model"], metrics["rules"]
    b = metrics["same_review_budget"]
    print(f"risk  {version}: holdout {metrics['holdout_rows']} rows, {metrics['holdout_chargebacks']} chargebacks")
    print(f"      PR-AUC model {m['pr_auc']:.3f} vs rules {r['pr_auc']:.3f} | ROC-AUC {m['roc_auc']:.3f} vs {r['roc_auc']:.3f}")
    print(f"      same review budget ({b['payments_flagged']} payments): recall model {b['model_recall']:.0%} vs rules {b['rules_recall']:.0%}")
    print(f"      at review>={REVIEW_AT}: model flags {m['review']['flagged']} (precision {m['review']['precision']}), rules flag {r['review']['flagged']}")
    for bud in metrics["budgets"]:
        print(f"      review {bud['share']:.1%} of payments ({bud['payments']}): recall model {bud['model_recall']:.0%} vs rules {bud['rules_recall']:.0%}")
    print(f"      top features: {', '.join(i['feature'] for i in metrics['importance'][:4])}")
    print(f"outliers {outliers.version}: {len(ts)} rows; scores p50={np.median(outliers.score(ts.X)):.0f}")
    return card


if __name__ == "__main__":
    main()
