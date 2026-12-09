"""Python ML Inference Service for MedGrid Demand Forecasting."""
from __future__ import annotations

from datetime import date, timedelta
import hmac
import math
import os
from pathlib import Path
from typing import List, Optional

import joblib
import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent
MODEL_PATH = ROOT / "demand_model.pkl"
FEATURES = [
    "facility_id",
    "medicine_id",
    "weekday",
    "is_weekend",
    "month",
    "lag_1",
    "lag_7",
    "lag_14",
    "mean_7",
    "mean_28",
    "std_7",
    "trend_ratio",
]

app = FastAPI(title="MedGrid ML Forecasting Service", version="1.0.0")
_artifact: Optional[dict] = None


def verify_ml_secret(x_ml_secret: Optional[str] = Header(default=None)):
    expected = os.environ.get("ML_SERVICE_SECRET", "")
    if expected and (not x_ml_secret or not hmac.compare_digest(x_ml_secret, expected)):
        raise HTTPException(status_code=401, detail="Invalid ML service secret.")


class HistoryPoint(BaseModel):
    date: str
    requested_qty: float = Field(ge=0)
    closing_stock: Optional[float] = None


class PredictRequest(BaseModel):
    facility_id: str
    medicine_id: str
    horizon: int = Field(default=14, ge=1, le=90)
    current_stock: float = Field(ge=0)
    history: List[HistoryPoint] = Field(default_factory=list)


class BatchPredictRequest(BaseModel):
    items: List[PredictRequest] = Field(default_factory=list)


def _ensure_cat_index(art: dict) -> dict:
    if "_cat_index" not in art:
        cats = art.get("categories", {})
        art["_cat_index"] = {
            col: {val: idx for idx, val in enumerate(vals)}
            for col, vals in cats.items()
        }
    return art


def get_artifact() -> Optional[dict]:
    global _artifact
    if _artifact is None and MODEL_PATH.exists():
        _artifact = _ensure_cat_index(joblib.load(MODEL_PATH))
    elif _artifact is not None:
        _ensure_cat_index(_artifact)
    return _artifact


def _build_feature_row(fac_idx: int, med_idx: int, forecast_dt: date, series: list[float]) -> list[float]:
    weekday = forecast_dt.weekday()
    w7 = series[-7:]
    w28 = series[-28:]
    n7 = len(w7)
    mean_7 = sum(w7) / n7
    mean_28 = sum(w28) / len(w28)
    std_7 = math.sqrt(sum((x - mean_7) ** 2 for x in w7) / (n7 - 1)) if n7 > 1 else 0.0
    return [
        float(fac_idx),
        float(med_idx),
        float(weekday),
        1.0 if weekday >= 5 else 0.0,
        float(forecast_dt.month),
        float(series[-1]),
        float(series[-7]),
        float(series[-14]),
        mean_7,
        mean_28,
        std_7,
        mean_7 / (mean_28 + 1.0),
    ]


@app.get("/health")
def health():
    art = get_artifact()
    return {
        "status": "ok",
        "model_loaded": art is not None,
        "model_version": art.get("model_version", "untrained") if art else "cold-start-fallback",
        "trained_through": art.get("trained_through") if art else None,
    }


def _prepare_series(req: PredictRequest):
    if not req.history:
        raise HTTPException(status_code=400, detail="Historical consumption data is required for ML forecasting.")
    daily: dict[date, float] = {}
    for h in req.history:
        try:
            dt = date.fromisoformat(h.date[:10])
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid history date: {h.date}") from exc
        daily[dt] = daily.get(dt, 0.0) + float(h.requested_qty)
    min_dt = min(daily)
    max_dt = max(daily)
    span = (max_dt - min_dt).days + 1
    series = [daily.get(min_dt + timedelta(days=offset), 0.0) for offset in range(span)]
    if len(series) < 28:
        pad = sum(series) / len(series)
        series = [pad] * (28 - len(series)) + series
    return series, max_dt


def _can_use_lgbm(art: Optional[dict], facility_id: str, medicine_id: str) -> bool:
    if art is None:
        return False
    cat_index = _ensure_cat_index(art)["_cat_index"]
    return facility_id in cat_index.get("facility_id", {}) and medicine_id in cat_index.get("medicine_id", {})


def _run_single(req: PredictRequest, art: Optional[dict]) -> dict:
    series, origin = _prepare_series(req)
    stock = float(req.current_stock)
    predictions = []
    first_shortage_on: Optional[str] = None
    total_predicted_demand = 0.0

    use_lgbm = _can_use_lgbm(art, req.facility_id, req.medicine_id)
    model_version = art["model_version"] if (use_lgbm and art is not None) else "moving-avg-fallback"

    if use_lgbm and art is not None:
        fac_idx = art["_cat_index"]["facility_id"][req.facility_id]
        med_idx = art["_cat_index"]["medicine_id"][req.medicine_id]
        booster = art["model"].booster_

    for h in range(1, req.horizon + 1):
        forecast_dt = origin + timedelta(days=h)
        if use_lgbm and art is not None:
            row = np.array([_build_feature_row(fac_idx, med_idx, forecast_dt, series)], dtype=np.float64)
            demand = float(max(0.0, booster.predict(row)[0]))
        else:
            w7 = series[-7:]
            w28 = series[-28:]
            demand = float(max(0.0, 0.6 * (sum(w7) / len(w7)) + 0.4 * (sum(w28) / len(w28))))

        unmet = float(max(0.0, demand - stock))
        stock = float(max(0.0, stock - demand))
        stockout = unmet > 0.0
        if stockout and first_shortage_on is None:
            first_shortage_on = forecast_dt.isoformat()

        series.append(demand)
        total_predicted_demand += demand
        predictions.append(
            {
                "forecast_date": forecast_dt.isoformat(),
                "predicted_demand": round(demand, 2),
                "projected_stock": round(stock, 2),
                "projected_unmet_demand": round(unmet, 2),
                "stockout_predicted": stockout,
            }
        )

    return {
        "facility_id": req.facility_id,
        "medicine_id": req.medicine_id,
        "as_of_date": origin.isoformat(),
        "model_version": model_version,
        "first_shortage_on": first_shortage_on,
        "total_predicted_demand": round(total_predicted_demand, 2),
        "predictions": predictions,
    }


@app.post("/predict", dependencies=[Depends(verify_ml_secret)])
def predict(req: PredictRequest):
    return _run_single(req, get_artifact())


@app.post("/predict-batch", dependencies=[Depends(verify_ml_secret)])
def predict_batch(req: BatchPredictRequest):
    art = get_artifact()
    if not req.items:
        return {"count": 0, "results": []}

    lgbm_items = []
    fallback_items = []
    for item in req.items:
        if _can_use_lgbm(art, item.facility_id, item.medicine_id):
            lgbm_items.append(item)
        else:
            fallback_items.append(item)

    results = [_run_single(item, art) for item in fallback_items]

    if lgbm_items and art is not None:
        max_horizon = max(item.horizon for item in lgbm_items)
        fac_map = art["_cat_index"]["facility_id"]
        med_map = art["_cat_index"]["medicine_id"]
        booster = art["model"].booster_
        states = []
        for item in lgbm_items:
            series, origin = _prepare_series(item)
            states.append({
                "item": item,
                "fac_idx": fac_map[item.facility_id],
                "med_idx": med_map[item.medicine_id],
                "series": series,
                "origin": origin,
                "stock": float(item.current_stock),
                "predictions": [],
                "first_shortage_on": None,
                "total_demand": 0.0,
            })

        buf = np.empty((len(states), len(FEATURES)), dtype=np.float64)
        for h in range(1, max_horizon + 1):
            active = [s for s in states if h <= s["item"].horizon]
            if not active:
                break
            for idx, s in enumerate(active):
                forecast_dt = s["origin"] + timedelta(days=h)
                buf[idx] = _build_feature_row(s["fac_idx"], s["med_idx"], forecast_dt, s["series"])
            preds = np.maximum(0.0, booster.predict(buf[: len(active)]))

            for s, pred_val in zip(active, preds):
                forecast_dt = s["origin"] + timedelta(days=h)
                demand = float(pred_val)
                unmet = float(max(0.0, demand - s["stock"]))
                s["stock"] = float(max(0.0, s["stock"] - demand))
                stockout = unmet > 0.0
                if stockout and s["first_shortage_on"] is None:
                    s["first_shortage_on"] = forecast_dt.isoformat()
                s["series"].append(demand)
                s["total_demand"] += demand
                s["predictions"].append({
                    "forecast_date": forecast_dt.isoformat(),
                    "predicted_demand": round(demand, 2),
                    "projected_stock": round(s["stock"], 2),
                    "projected_unmet_demand": round(unmet, 2),
                    "stockout_predicted": stockout,
                })

        for s in states:
            results.append({
                "facility_id": s["item"].facility_id,
                "medicine_id": s["item"].medicine_id,
                "as_of_date": s["origin"].isoformat(),
                "model_version": art["model_version"],
                "first_shortage_on": s["first_shortage_on"],
                "total_predicted_demand": round(s["total_demand"], 2),
                "predictions": s["predictions"],
            })

    return {"count": len(results), "results": results}
