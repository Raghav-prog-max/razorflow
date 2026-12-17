"""Loading the exported training set without pandas: csv + numpy is all it needs."""

from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import numpy as np

from .features import FEATURE_NAMES


@dataclass
class TrainingSet:
    ids: list[str]
    created_at: np.ndarray  # datetime64[ms]
    X: np.ndarray  # (n, len(FEATURE_NAMES))
    rules_score: np.ndarray
    amount: np.ndarray  # paise
    y: np.ndarray  # 1 = chargeback
    mature: np.ndarray  # bool: label is final

    def __len__(self) -> int:
        return len(self.ids)

    def subset(self, mask: np.ndarray) -> "TrainingSet":
        return TrainingSet(
            [i for i, m in zip(self.ids, mask) if m],
            self.created_at[mask], self.X[mask], self.rules_score[mask], self.amount[mask], self.y[mask], self.mature[mask],
        )


def load(path: Path) -> TrainingSet:
    with path.open(newline="") as f:
        reader = csv.DictReader(f)
        missing = [c for c in FEATURE_NAMES if c not in (reader.fieldnames or [])]
        if missing:
            raise ValueError(f"training set is missing features {missing}: re-run `npm run ml:export`")
        rows = list(reader)
    if not rows:
        raise ValueError(f"{path} has no rows")
    return TrainingSet(
        ids=[r["payment_id"] for r in rows],
        created_at=np.array([datetime.fromisoformat(r["created_at"].replace("Z", "+00:00")).replace(tzinfo=None) for r in rows], dtype="datetime64[ms]"),
        X=np.array([[float(r[c]) for c in FEATURE_NAMES] for r in rows], dtype=np.float64),
        rules_score=np.array([float(r["rules_score"]) for r in rows]),
        amount=np.array([float(r["amount"]) for r in rows]),
        y=np.array([int(r["label"]) for r in rows]),
        mature=np.array([r["mature"] == "1" for r in rows]),
    )


def time_split(ts: TrainingSet, holdout: float = 0.25) -> tuple[TrainingSet, TrainingSet]:
    """Train on the past, evaluate on the most recent mature slice — never shuffle time."""
    mature = ts.subset(ts.mature)
    order = np.argsort(mature.created_at)
    cut = int(len(order) * (1 - holdout))
    train_mask = np.zeros(len(mature), dtype=bool)
    train_mask[order[:cut]] = True
    return mature.subset(train_mask), mature.subset(~train_mask)
