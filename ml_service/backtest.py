"""Evaluate recursive forecasts against a seven-day mean at four weekly origins."""
import json

import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor

from .app import PredictRequest, HistoryPoint, predict_batch, BatchPredictRequest
from . import app as inference
from .train_model import ROOT, IDS, load_data, build_features, encode_features


def evaluate():
    history = load_data()
    origins = pd.date_range(end=history.date.max() - pd.Timedelta(days=30), periods=4, freq="7D")
    errors = {h: [] for h in (7, 14, 30)}
    facilities = {}
    missed = {h:0 for h in errors}
    actual_shortages = {h:0 for h in errors}
    false_alarms = {h: 0 for h in errors}
    timing_errors = {h: [] for h in errors}
    for origin in origins:
        past = history[history.date <= origin]
        categories = {k: sorted(past[k].unique()) for k in IDS}
        train = build_features(past)
        model = LGBMRegressor(
            n_estimators=150,
            learning_rate=0.04,
            num_leaves=23,
            min_child_samples=25,
            reg_alpha=0.1,
            reg_lambda=1.0,
            subsample=0.85,
            subsample_freq=1,
            colsample_bytree=0.85,
            random_state=42,
            n_jobs=2,
            verbosity=-1,
        )
        model.fit(encode_features(train, categories), train.requested_qty, categorical_feature=IDS)
        inference._artifact = dict(model=model, categories=categories, model_version="lightgbm-colab-v2")
        openings = past.groupby(IDS).closing_stock.last()
        requests = []
        baselines = {}
        for (f,m), group in past.groupby(IDS):
            requests.append(PredictRequest(facility_id=f, medicine_id=m, horizon=30,
                current_stock=group.closing_stock.iloc[-1], history=[
                    HistoryPoint(date=r.date.date().isoformat(), requested_qty=r.requested_qty)
                    for r in group.tail(28).itertuples()]))
            baselines[f,m] = group.requested_qty.tail(7).mean()
        actual = history[history.date > origin].set_index(IDS + ["date"]).requested_qty
        for r in predict_batch(BatchPredictRequest(items=requests))["results"]:
            pair = r["facility_id"], r["medicine_id"]
            y = np.array([actual.loc[(*pair,pd.Timestamp(d["forecast_date"]))] for d in r["predictions"]])
            pred = np.array([d["predicted_demand"] for d in r["predictions"]])
            for h, values in errors.items():
                absolute_error = abs(y[:h]-pred[:h])
                values.extend(zip(absolute_error, abs(y[:h]-baselines[pair])))
                facilities.setdefault(pair[0], {}).setdefault(h, []).extend(absolute_error)
                observed = np.flatnonzero(np.cumsum(y[:h]) > openings.loc[pair])
                predicted = np.flatnonzero(np.cumsum(pred[:h]) > openings.loc[pair])
                false_alarms[h] += int(predicted.size > 0 and observed.size == 0)
                if predicted.size and observed.size:
                    timing_errors[h].append(abs(int(predicted[0]) - int(observed[0])))
                if y[:h].sum() > openings.loc[pair]:
                    actual_shortages[h] += 1
                    missed[h] += int(pred[:h].sum() <= openings.loc[pair])
    result = {str(h):dict(mae=round(float(np.mean(v,axis=0)[0]),3),
                          baseline_mae=round(float(np.mean(v,axis=0)[1]),3), observations=len(v), missed_shortages=missed[h],
                          false_alarms=false_alarms[h], matched_shortages=len(timing_errors[h]),
                          stockout_date_mae_days=round(float(np.mean(timing_errors[h])), 3) if timing_errors[h] else None,
                          actual_shortages_no_receipts=actual_shortages[h])
              for h,v in errors.items()}
    (ROOT/"backtest.json").write_text(json.dumps(dict(origins=[str(d.date()) for d in origins],
        facility_mae={f:{h:round(float(np.mean(v)),3) for h,v in groups.items()} for f,groups in facilities.items()},
        horizons=result, model_version="lightgbm-colab-v2"),indent=2)+"\n")
    print(result)


if __name__ == "__main__":
    evaluate()
