"""Validate GridCast's forecasting method on real commercial-building meter data.

The same recipe the SEWA demo uses (features -> XGBoost / LightGBM / CatBoost -> hour-ahead forecast), but trained on ONE
building's own history and tested on its later months. Also scores what the GridCast product promises:
monthly peak (MD) accuracy, peak-hour detection, alerts, bill accuracy and realistic demand-response savings.
"""
from __future__ import annotations
import warnings
import numpy as np
import pandas as pd
import xgboost as xgb, lightgbm as lgb, catboost as cb
from sklearn.model_selection import TimeSeriesSplit
from dr_reference import apply_dr

warnings.filterwarnings("ignore")
SEED = 42
LAGS = [1, 2, 3, 24, 48, 168]
PARAMS = {"XGBoost": dict(n_estimators=600, learning_rate=0.05, max_depth=6, subsample=0.8, colsample_bytree=0.8, reg_lambda=1.0, min_child_weight=1),
          "LightGBM": dict(n_estimators=600, learning_rate=0.05, num_leaves=31, subsample=0.8, colsample_bytree=0.8, min_child_samples=20, reg_lambda=0.0),
          "CatBoost": dict(iterations=600, learning_rate=0.05, depth=6, l2_leaf_reg=3.0)}
MODELS = list(PARAMS)

# RP4 tariffs (RM/kWh, RM/kW/month) — same numbers as the web app
TARIFFS = {"MV ToU": dict(ep=.3132, eo=.2723, cap=30.19, net=66.87, ret=200, afa=3.61, md_peak_only=True, ps=14, pe=22),
           "MV General": dict(ep=.2983, eo=.2983, cap=29.43, net=59.84, ret=200, afa=3.61, md_peak_only=False, ps=14, pe=22)}


def build_model(name, p):
    if name == "XGBoost": return xgb.XGBRegressor(**p, random_state=SEED, n_jobs=-1)
    if name == "LightGBM": return lgb.LGBMRegressor(**p, subsample_freq=1, random_state=SEED, n_jobs=-1, verbose=-1)
    return cb.CatBoostRegressor(**p, random_seed=SEED, verbose=0, thread_count=-1, allow_writing_files=False)


def make_features(y: pd.Series, H=1, weather: pd.DataFrame | None = None, weekend=(5, 6), site_specific=True) -> pd.DataFrame:
    """y: hourly kW on a regular hourly index (timestamps = hour START; gaps stay NaN)."""
    y = y.asfreq("h")
    d = pd.DataFrame({"load": y})
    for lag in LAGS:
        if lag >= H: d[f"lag_{lag}"] = y.shift(lag)
    base = y.shift(H)
    d["roll_mean_24"] = base.rolling(24, min_periods=20).mean(); d["roll_std_24"] = base.rolling(24, min_periods=20).std(); d["roll_mean_168"] = base.rolling(168, min_periods=140).mean()
    d["hour_sin"] = np.sin(2 * np.pi * d.index.hour / 24); d["hour_cos"] = np.cos(2 * np.pi * d.index.hour / 24)
    if site_specific:
        d["hour"] = d.index.hour; d["dayofweek"] = d.index.dayofweek; d["is_weekend"] = d.index.dayofweek.isin(weekend).astype(int)
    if weather is not None:
        d = d.join(weather.reindex(d.index))
    return d


def evaluate(y, p):
    y, p = np.asarray(y, float), np.asarray(p, float); m = y.mean()
    return {"MAE": float(np.mean(np.abs(y - p))), "RMSE": float(np.sqrt(np.mean((y - p) ** 2))),
            "CV_RMSE_%": float(np.sqrt(np.mean((y - p) ** 2)) / m * 100), "NMBE_%": float(np.sum(y - p) / (len(y) * m) * 100),
            "MAPE_%": float(np.mean(np.abs(y - p) / np.maximum(y, 1e-6)) * 100), "R2": float(1 - np.sum((y - p) ** 2) / np.sum((y - y.mean()) ** 2))}


def ashrae_hourly_pass(m):  # ASHRAE Guideline 14, hourly calibration criteria
    return bool(abs(m["NMBE_%"]) <= 10 and m["CV_RMSE_%"] <= 30)


def late_folds(n, n_splits=5, use_last=2):
    return list(TimeSeriesSplit(n_splits=n_splits).split(np.arange(n)))[-use_last:]


def fit_all(tr: pd.DataFrame, te: pd.DataFrame, feats, models=MODELS):
    preds, fitted = {}, {}
    for n in models:
        m = build_model(n, PARAMS[n]).fit(tr[feats], tr["load"]); fitted[n] = m; preds[n] = m.predict(te[feats])
    if "XGBoost" in preds and "LightGBM" in preds: preds["Blend"] = (preds["XGBoost"] + preds["LightGBM"]) / 2
    return preds, fitted


def interval_quantiles(tr: pd.DataFrame, feats, name="XGBoost"):
    rel = []
    for a, b in late_folds(len(tr)):
        m = build_model(name, PARAMS[name]).fit(tr.iloc[a][feats], tr.iloc[a]["load"]); p = m.predict(tr.iloc[b][feats])
        rel.append(tr.iloc[b]["load"].values / np.maximum(p, 1e-6) - 1)
    return np.quantile(np.concatenate(rel), [0.05, 0.95])


# --------------------------------------------------------------------------- GridCast-specific scoring
def peak_mask(idx, t):
    return np.asarray((idx.hour >= t["ps"]) & (idx.hour < t["pe"]) & ~np.isin(idx.dayofweek, [5, 6]))


def monthly_bill(load, idx, t):
    pm = peak_mask(idx, t); md = pm if t["md_peak_only"] else np.ones(len(idx), bool); rows = {}
    s = pd.Series(load, index=idx)
    for mth, g in s.groupby(idx.to_period("M")):
        k = (idx.to_period("M") == mth); pk, off = s[k & pm].sum(), s[k & ~pm].sum(); mdkw = s[k & md].max()
        rows[str(mth)] = dict(total=pk * t["ep"] + off * t["eo"] + (pk + off) * t["afa"] / 100 + mdkw * (t["cap"] + t["net"]) + t["ret"], md=float(mdkw), kwh=float(pk + off))
    return rows


def system_scores(y: pd.Series, p: np.ndarray, thr_peak: float, q, flex_frac=0.10):
    """y: actual kW (test), p: forecast kW (aligned). Returns the numbers GridCast's promises depend on."""
    idx = y.index; yv = y.values; out = {}
    # 1. peak-hour detection
    yt, pt = yv >= thr_peak, p >= thr_peak
    tp = (yt & pt).sum(); out["peak_hour_precision"] = float(tp / max(pt.sum(), 1)); out["peak_hour_recall"] = float(tp / max(yt.sum(), 1))
    out["peak_hour_F1"] = float(2 * tp / max(pt.sum() + yt.sum(), 1))
    # 2. daily peak hour (weekdays)
    df = pd.DataFrame({"y": yv, "p": p}, index=idx); wk = df[df.index.dayofweek < 5]
    ya = wk.groupby(wk.index.date)["y"].apply(lambda s: s.values.argmax()); pa = wk.groupby(wk.index.date)["p"].apply(lambda s: s.values.argmax())
    n = min(len(ya), len(pa)); ok = (ya.values[:n] - pa.values[:n]); full = wk.groupby(wk.index.date).size().values[:n] == 24
    out["daily_peak_hour_within_1h_%"] = float((np.abs(ok[full]) <= 1).mean() * 100)
    # 3. interval coverage
    lo, hi = p * (1 + q[0]), p * (1 + q[1]); out["interval_coverage_%"] = float(np.mean((yv >= lo) & (yv <= hi)) * 100)
    # 4. tariffs: monthly peak (MD) error, bill error, alerts, realistic DR savings
    out["tariffs"] = {}
    for tn, t in TARIFFS.items():
        ba, bf = monthly_bill(yv, idx, t), monthly_bill(p, idx, t)
        months = [m for m in ba if (idx.to_period("M") == m).sum() >= 24 * 20]       # skip tiny partial months
        md_err = [abs(bf[m]["md"] / ba[m]["md"] - 1) * 100 for m in months]; bill_err = [abs(bf[m]["total"] / ba[m]["total"] - 1) * 100 for m in months]
        # alerts: forecast within 3% of / above the running monthly peak (MD window), like the app
        pm = peak_mask(idx, t); md = pm if t["md_peak_only"] else np.ones(len(idx), bool); alerts = real = tp_a = 0
        for mth in months:
            k = np.flatnonzero(idx.to_period("M") == mth); run = np.nan
            for j, i in enumerate(k):
                prev = run
                if md[i] and (np.isnan(run) or yv[i] > run): run = yv[i]
                if not md[i] or np.isnan(prev) or j < 24: continue
                a_, r_ = p[i] > prev * 0.97, yv[i] > prev; alerts += a_; real += r_; tp_a += (a_ and r_)
        # DR: plan on forecast, apply to the real meter (realistic) vs plan on the real meter (perfect-forecast ceiling)
        flex = flex_frac * float(np.nanmax(yv)); sd = idx.normalize().values.astype("datetime64[D]"); mo = np.asarray(idx.year * 12 + idx.month)
        planned, _ = apply_dr(p.astype(float), sd, mo, pm, md, "Load shifting", flex, 4, 5, 8)
        real_out = np.maximum(0, yv - (p - planned)); perfect, _ = apply_dr(yv.astype(float), sd, mo, pm, md, "Load shifting", flex, 4, 5, 8)
        b0, b1, b2 = ba, monthly_bill(real_out, idx, t), monthly_bill(perfect, idx, t)
        sv_real = sum(b0[m]["total"] - b1[m]["total"] for m in months); sv_perf = sum(b0[m]["total"] - b2[m]["total"] for m in months); tot = sum(b0[m]["total"] for m in months)
        out["tariffs"][tn] = {"months": len(months), "MD_error_mean_%": float(np.mean(md_err)), "MD_error_max_%": float(np.max(md_err)),
                              "bill_error_mean_%": float(np.mean(bill_err)), "alerts": int(alerts), "new_peaks": int(real), "alerts_caught_peaks": int(tp_a),
                              "alert_precision_%": float(tp_a / alerts * 100) if alerts else None, "peak_recall_%": float(tp_a / real * 100) if real else None,
                              "dr_saving_realistic_RM": float(sv_real), "dr_saving_perfect_RM": float(sv_perf), "dr_realistic_%_of_bill": float(sv_real / tot * 100), "dr_flex_kW": flex,
                              "monthly": {m: {"actual_md": ba[m]["md"], "forecast_md": bf[m]["md"], "actual_bill": ba[m]["total"], "forecast_bill": bf[m]["total"]} for m in months}}
    return out
