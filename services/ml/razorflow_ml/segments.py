"""Customer segments from recency, frequency and monetary value (RFM), by k-means.

Clusters are unlabelled by nature; they are named by where their centre sits on a
single "value" axis, so the names stay stable when the data shifts.
"""

from __future__ import annotations

import numpy as np
from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler

NAMES = ["Champions", "Loyal", "Promising", "Needs attention", "Dormant"]


def segment(customers: list[dict], k: int = 5) -> dict:
    if len(customers) < k * 4:
        raise ValueError(f"need at least {k * 4} customers to segment")
    X = np.array([[c["recency_days"], c["frequency"], c["monetary"]] for c in customers], dtype=float)
    # Logs tame the long tails; recency is negated so "higher is better" on every axis.
    feats = np.column_stack([-np.log1p(X[:, 0]), np.log1p(X[:, 1]), np.log1p(X[:, 2] / 100)])
    scaler = StandardScaler().fit(feats)
    Z = scaler.transform(feats)
    km = KMeans(n_clusters=k, n_init=4, random_state=0).fit(Z)
    value = km.cluster_centers_.sum(axis=1)
    rank = {int(c): i for i, c in enumerate(np.argsort(-value))}
    labels = [NAMES[rank[int(c)]] for c in km.labels_]
    summary = []
    for c in range(k):
        mask = km.labels_ == c
        summary.append({
            "name": NAMES[rank[c]], "customers": int(mask.sum()),
            "median_recency_days": float(np.median(X[mask, 0])), "median_frequency": float(np.median(X[mask, 1])),
            "median_monetary": float(np.median(X[mask, 2])), "total_monetary": float(X[mask, 2].sum()),
        })
    summary.sort(key=lambda s: NAMES.index(s["name"]))
    return {"assignments": [{"id": c["id"], "segment": l} for c, l in zip(customers, labels)], "segments": summary}
