"""Train and save the Colab-compatible LightGBM demand forecasting model."""
from pathlib import Path
import json
import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from sklearn.metrics import mean_absolute_error

ROOT = Path(__file__).resolve().parent
DATA_PATH = ROOT.parent / "consumption.csv"
MODEL_PATH = ROOT / "demand_model.pkl"
METRICS_PATH = ROOT / "metrics.json"

IDS = ["facility_id", "medicine_id"]
CATS = IDS
FEATURES = IDS + [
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


def load_data(csv_path: Path = DATA_PATH) -> pd.DataFrame:
    d = pd.read_csv(csv_path, parse_dates=["date"]).sort_values(IDS + ["date"]).reset_index(drop=True)
    return d


def build_features(d: pd.DataFrame) -> pd.DataFrame:
    d = d.copy()
    g = d.groupby(IDS)["requested_qty"]
    d["weekday"] = d.date.dt.dayofweek
    d["is_weekend"] = (d["weekday"] >= 5).astype(int)
    d["month"] = d.date.dt.month
    for lag in (1, 7, 14):
        d[f"lag_{lag}"] = g.shift(lag)
    for n in (7, 28):
        d[f"mean_{n}"] = g.transform(lambda s: s.shift(1).rolling(n).mean())
    d["std_7"] = g.transform(lambda s: s.shift(1).rolling(7).std()).fillna(0.0)
    d["trend_ratio"] = d["mean_7"] / (d["mean_28"] + 1.0)
    return d.dropna(subset=FEATURES)


def encode_features(x: pd.DataFrame, categories: dict) -> pd.DataFrame:
    x = x[FEATURES].copy()
    for c, values in categories.items():
        x[c] = pd.Categorical(x[c], categories=values)
    return x


def train_and_save():
    d = load_data()
    cutoff = d.date.max() - pd.Timedelta(days=28)
    training = d[d.date <= cutoff]
    cats = {c: sorted(training[c].unique().tolist()) for c in CATS}

    x_train = build_features(training)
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
    model.fit(encode_features(x_train, cats), x_train.requested_qty, categorical_feature=CATS)

    # Evaluate on last 28 days
    val = build_features(d)
    val = val[val.date > cutoff]
    preds = np.maximum(0, model.predict(encode_features(val, cats)))
    mae = float(mean_absolute_error(val.requested_qty, preds))

    # Refit on all history
    full_cats = {c: sorted(d[c].unique().tolist()) for c in CATS}
    x_full = build_features(d)
    full_model = LGBMRegressor(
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
    full_model.fit(encode_features(x_full, full_cats), x_full.requested_qty, categorical_feature=CATS)

    artifact = {
        "model": full_model,
        "categories": full_cats,
        "features": FEATURES,
        "model_version": "lightgbm-colab-v2",
        "trained_through": d.date.max().date().isoformat(),
    }
    joblib.dump(artifact, MODEL_PATH)
    metrics = {
        "mae": round(mae, 4),
        "model_version": "lightgbm-colab-v2",
        "trained_through": artifact["trained_through"],
        "rows": int(len(d)),
    }
    METRICS_PATH.write_text(json.dumps(metrics, indent=2))
    print(f"Saved {MODEL_PATH} with metrics: {metrics}")


if __name__ == "__main__":
    train_and_save()
