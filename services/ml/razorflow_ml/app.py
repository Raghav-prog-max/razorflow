"""HTTP surface of the ML service. Stateless: the API sends features and series, the
service answers. Models load once at start-up; if the risk model has not been
trained yet, scoring answers 503 and the API falls back to its rules scorer."""

from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from pathlib import Path

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .anomaly import OutlierModel, segment_anomalies
from .features import FEATURE_NAMES
from .forecast import forecast
from .intent import classify, train_intents
from .risk import RiskModel
from .segments import segment

ARTIFACTS = Path(os.environ.get("ML_ARTIFACTS", Path(__file__).resolve().parent.parent / "artifacts"))
state: dict = {}


def _load() -> None:
    state.clear()
    state["intent"] = train_intents()
    if (ARTIFACTS / "risk.joblib").exists():
        state["risk"] = joblib.load(ARTIFACTS / "risk.joblib")
        state["outliers"] = joblib.load(ARTIFACTS / "outliers.joblib")
        state["card"] = json.loads((ARTIFACTS / "model_card.json").read_text())


@asynccontextmanager
async def lifespan(_: FastAPI):
    _load()
    yield


app = FastAPI(title="RazorFlow ML", version="0.1.0", lifespan=lifespan)


def _matrix(rows: list[dict[str, float]]) -> np.ndarray:
    missing = [f for f in FEATURE_NAMES if rows and f not in rows[0]]
    if missing:
        raise HTTPException(422, f"rows are missing features {missing}")
    return np.array([[float(r[f]) for f in FEATURE_NAMES] for r in rows], dtype=np.float64)


@app.get("/health")
def health() -> dict:
    risk: RiskModel | None = state.get("risk")
    out: OutlierModel | None = state.get("outliers")
    return {"ok": True, "models": {"risk": risk.version if risk else "untrained", "outliers": out.version if out else "untrained", "intent": "tfidf-logreg"}}


class ScoreRequest(BaseModel):
    rows: list[dict[str, float]] = Field(min_length=1, max_length=1000)


@app.post("/v1/risk/score")
def risk_score(req: ScoreRequest) -> dict:
    model: RiskModel | None = state.get("risk")
    if model is None:
        raise HTTPException(503, "risk model not trained: run `python -m razorflow_ml.train`")
    X = _matrix(req.rows)
    scores = model.score(X)
    reasons = model.explain(X)
    return {"scores": [{"score": int(s), "reasons": r, "model_version": model.version} for s, r in zip(scores, reasons)]}


@app.get("/v1/models")
def models() -> dict:
    if "card" not in state:
        raise HTTPException(503, "no trained models yet")
    return state["card"]


class OutlierRequest(BaseModel):
    rows: list[dict] = Field(min_length=1, max_length=5000)  # {"id": str, "features": {...}}
    top: int = Field(10, ge=1, le=50)


@app.post("/v1/anomalies/payments")
def outlier_payments(req: OutlierRequest) -> dict:
    model: OutlierModel | None = state.get("outliers")
    if model is None:
        raise HTTPException(503, "outlier model not trained")
    X = _matrix([r["features"] for r in req.rows])
    pct = model.score(X)
    order = np.argsort(-pct)[: req.top]
    return {
        "model_version": model.version,
        "items": [{"id": req.rows[i]["id"], "percentile": round(float(pct[i]), 2), "why": model.why(X[i])} for i in order],
        "share_above_99": float((pct >= 99).mean()),
    }


class SegmentAnomalyRequest(BaseModel):
    segments: list[dict] = Field(min_length=1, max_length=500)
    alpha: float = Field(0.01, gt=0, lt=0.2)


@app.post("/v1/anomalies/segments")
def anomalous_segments(req: SegmentAnomalyRequest) -> dict:
    return {"segments": segment_anomalies(req.segments, req.alpha)}


class ForecastRequest(BaseModel):
    history: list[dict] = Field(min_length=42, max_length=1200)
    horizon: int = Field(30, ge=7, le=90)


@app.post("/v1/forecast")
def volume_forecast(req: ForecastRequest) -> dict:
    try:
        return forecast(req.history, req.horizon)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


class SegmentRequest(BaseModel):
    customers: list[dict] = Field(min_length=1, max_length=50_000)


@app.post("/v1/segments")
def customer_segments(req: SegmentRequest) -> dict:
    try:
        return segment(req.customers)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


class IntentRequest(BaseModel):
    text: str = Field(min_length=1, max_length=300)


@app.post("/v1/intent")
def intent(req: IntentRequest) -> dict:
    return classify(state["intent"], req.text)
