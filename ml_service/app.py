"""Python ML Inference Service for MedGrid Demand Forecasting."""
from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path
from typing import List, Optional

import joblib
import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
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


def get_artifact() -> Optional[dict]:
    global _artifact
    if _artifact is None and MODEL_PATH.exists():
        art = joblib.load(MODEL_PATH)
        cats = art.get("categories", {})
        art["_cat_index"] = {
            col: {val: idx for idx, val in enumerate(vals)}
            for col, vals in cats.items()
        }
        _artifact = art
    return _artifact


def _build_feature_row(fac_idx: int, med_idx: int, forecast_dt: date, series: list[float]) -> list[float]:
    weekday = forecast_dt.weekday()
    w7 = series[-7:]
    w28 = series[-28:]
    mean_7 = float(np.mean(w7))
    mean_28 = float(np.mean(w28))
    std_7 = float(np.std(w7, ddof=1)) if len(w7) > 1 else 0.0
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
    hist_df = pd.DataFrame([h.model_dump() for h in req.history])
    hist_df["date"] = pd.to_datetime(hist_df["date"])
    # Aggregate same-day transactions and zero-fill missing calendar days
    daily = hist_df.groupby("date", as_index=True)["requested_qty"].sum().sort_index()
    full_idx = pd.date_range(daily.index.min(), daily.index.max(), freq="D")
    daily = daily.reindex(full_idx, fill_value=0.0)
    series = daily.astype(float).tolist()
    while len(series) < 28:
        series.insert(0, float(np.mean(series)))
    return series, daily.index.max().date()


def _run_single(req: PredictRequest, art: Optional[dict]) -> dict:
    series, origin = _prepare_series(req)
    stock = float(req.current_stock)
    predictions = []
    first_shortage_on: Optional[str] = None
    total_predicted_demand = 0.0

    use_lgbm = (
        art is not None
        and req.facility_id in art["categories"].get("facility_id", [])
        and req.medicine_id in art["categories"].get("medicine_id", [])
    )
    model_version = art["model_version"] if use_lgbm else "moving-avg-fallback"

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
            demand = float(max(0.0, 0.6 * np.mean(series[-7:]) + 0.4 * np.mean(series[-28:])))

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


@app.post("/predict")
def predict(req: PredictRequest):
    return _run_single(req, get_artifact())


@app.post("/predict-batch")
def predict_batch(req: BatchPredictRequest):
    art = get_artifact()
    if not req.items:
        return {"count": 0, "results": []}

    lgbm_items = []
    fallback_items = []
    for item in req.items:
        can_use_lgbm = (
            art is not None
            and item.facility_id in art["categories"].get("facility_id", [])
            and item.medicine_id in art["categories"].get("medicine_id", [])
        )
        if can_use_lgbm:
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
