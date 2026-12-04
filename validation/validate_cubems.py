"""Validate GridCast on the CU-BEMS office building (Chulalongkorn University, Bangkok — a tropical, real commercial building).

    python prepare_cubems.py --src <folder with the 14 csv files>      # once
    python validate_cubems.py [--sewa "<SEWA workbook>"]               # writes results/cubems_results.json

Protocol: train on the first 12 months (1 Jul 2018 – 30 Jun 2019), test on the unseen months after that (Jul – 22 Oct 2019,
the last complete hours: the supplied 2019Floor6.csv is truncated). Hour-ahead forecasts, same recipe as the SEWA demo.
"""
import argparse, json, os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate_building as vb

HERE = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser(); ap.add_argument("--sewa", default=None, help="SEWA workbook, only needed for the zero-shot transfer test")
ap.add_argument("--out", default=os.path.join(HERE, "results", "cubems_results.json")); a = ap.parse_args()

raw = pd.read_csv(os.path.join(HERE, "data", "cubems_hourly.csv"), parse_dates=["timestamp"], index_col="timestamp")
y = raw["total_kw"].where(raw["valid_share"] > 0.9)            # hours where >10% of minutes are missing are treated as missing
TRAIN_END, TEST_START, TEST_END = pd.Timestamp("2019-06-30 23:00"), pd.Timestamp("2019-07-01 00:00"), pd.Timestamp("2019-10-22 12:00")
res = {"dataset": "CU-BEMS (Chulalongkorn University, Bangkok) — 7-storey 11,700 m² academic office building, AC + lighting + plug loads",
       "protocol": {"train": "2018-07-01 → 2019-06-30", "test": "2019-07-01 → 2019-10-22", "horizon": "1 hour ahead", "weather": "none (no outdoor weather in the dataset)"}}

d = vb.make_features(y, H=1)
feats = [c for c in d.columns if c != "load"]
d = d.dropna(); tr = d[:TRAIN_END]; te = d[TEST_START:TEST_END]
res["rows"] = {"train_hours": len(tr), "test_hours": len(te), "mean_kW_train": float(tr["load"].mean()), "mean_kW_test": float(te["load"].mean()), "peak_kW_test": float(te["load"].max())}
print("train", len(tr), "test", len(te), "| test mean", round(te["load"].mean()), "kW")

# ---------------------------------------------------------------- 1. per-building models (what GridCast does in deployment)
preds, fitted = vb.fit_all(tr, te, feats)
base = {"Naive (lag-1)": te["lag_1"].values, "Seasonal naive (lag-24)": te["lag_24"].values, "Seasonal naive (lag-168)": te["lag_168"].values}
acc = {n: vb.evaluate(te["load"], p) for n, p in {**preds, **base}.items()}
for n in acc: acc[n]["ASHRAE_G14_hourly_pass"] = vb.ashrae_hourly_pass(acc[n])
res["accuracy"] = acc
wk = te.index.dayofweek < 5
res["accuracy_weekday_working_hours_XGBoost"] = vb.evaluate(te["load"][wk & (te.index.hour >= 8) & (te.index.hour < 18)], preds["XGBoost"][wk & (te.index.hour >= 8) & (te.index.hour < 18)])
print(pd.DataFrame(acc).T.round(2)[["MAE", "RMSE", "CV_RMSE_%", "NMBE_%", "MAPE_%", "R2", "ASHRAE_G14_hourly_pass"]].to_string())

# ---------------------------------------------------------------- 2. GridCast-specific promises, using the XGBoost forecast
q = vb.interval_quantiles(tr, feats)
thr = float(np.quantile(tr["load"], 0.90))
res["gridcast"] = vb.system_scores(te["load"], preds["XGBoost"], thr, q)
res["gridcast"]["peak_threshold_kW"] = thr; res["gridcast"]["interval_quantiles"] = [float(x) for x in q]
res["gridcast_naive_baseline"] = vb.system_scores(te["load"], te["lag_1"].values, thr, q)
g = res["gridcast"]; print("\npeak-hour F1", round(g["peak_hour_F1"], 3), "| coverage", round(g["interval_coverage_%"], 1), "%")
for tn, t in g["tariffs"].items():
    print(f"{tn}: MD error mean {t['MD_error_mean_%']:.1f}% (max {t['MD_error_max_%']:.1f}%) | bill error {t['bill_error_mean_%']:.2f}% | alerts {t['alerts']} precision {t['alert_precision_%']} recall {t['peak_recall_%']} | DR realistic RM {t['dr_saving_realistic_RM']:.0f} vs perfect {t['dr_saving_perfect_RM']:.0f}")

# ---------------------------------------------------------------- 3. how much history is needed?
curve = {}
for months in (1, 2, 3, 6, 10):
    sub = d[TRAIN_END - pd.DateOffset(months=months): TRAIN_END]
    m = vb.build_model("XGBoost", vb.PARAMS["XGBoost"]).fit(sub[feats], sub["load"]); curve[months] = {"train_hours": len(sub), **vb.evaluate(te["load"], m.predict(te[feats]))}
res["history_needed_XGBoost"] = curve; print("\nhistory needed:", {k: (v["train_hours"], round(v["CV_RMSE_%"], 1)) for k, v in curve.items()})

# ---------------------------------------------------------------- 4. zero-shot: a model trained on SEWA, applied to this building
if a.sewa:
    sys.path.insert(0, os.path.join(HERE, "..", "pipeline")); import gridcast_pipeline as gp
    sewa, _ = gp.load_dataset(open(a.sewa, "rb").read()); s = sewa["load"].copy(); s.index = s.index - pd.Timedelta(hours=1)   # hour-ending -> start
    sf = vb.make_features(s, H=1, site_specific=False); sf = sf.dropna(); cols = [c for c in sf.columns if c != "load"]
    smean = float(sf["load"].mean()); bmean = float(tr["load"].mean())
    m = vb.build_model("XGBoost", vb.PARAMS["XGBoost"]).fit(sf[cols] / np.where(np.isin(sf[cols].columns, ["hour_sin", "hour_cos"]), 1, smean), sf["load"] / smean)
    bt = vb.make_features(y, H=1, site_specific=False).dropna()[TEST_START:TEST_END]; Xb = bt[cols].copy()
    for c in cols:
        if c not in ("hour_sin", "hour_cos"): Xb[c] = Xb[c] / bmean
    pz = m.predict(Xb) * bmean; yz = bt["load"]
    res["zero_shot_SEWA_to_CUBEMS"] = vb.evaluate(yz, pz); res["zero_shot_SEWA_to_CUBEMS"]["note"] = "model trained on SEWA only (no weather, no weekday features), inputs rescaled to the building's mean"
    btr = vb.make_features(y, H=1, site_specific=False).dropna()[:TRAIN_END]
    mb = vb.build_model("XGBoost", vb.PARAMS["XGBoost"]).fit(btr[cols], btr["load"])
    res["same_features_trained_on_the_building"] = vb.evaluate(yz, mb.predict(bt[cols]))
    print("\nzero-shot SEWA→building:", {k: round(v, 2) for k, v in res["zero_shot_SEWA_to_CUBEMS"].items() if isinstance(v, float)}); print("same features, trained on the building:", {k: round(v, 2) for k, v in res["same_features_trained_on_the_building"].items()})

# ---------------------------------------------------------------- 5. evidence for the what-if assumptions (real shares of AC / lighting / plug)
ok = raw.dropna(subset=["total_kw"]); wkd = ok[ok.index.dayofweek < 5]
res["load_shares"] = {"overall_%": {c: float(ok[c].sum() / ok["total_kw"].sum() * 100) for c in ("ac_kw", "light_kw", "plug_kw")},
                      "weekday_14_22_%": {c: float(wkd[(wkd.index.hour >= 14) & (wkd.index.hour < 22)][c].sum() / wkd[(wkd.index.hour >= 14) & (wkd.index.hour < 22)]["total_kw"].sum() * 100) for c in ("ac_kw", "light_kw", "plug_kw")},
                      "weekday_profile_kW": {c: wkd.groupby(wkd.index.hour)[c].mean().round(1).tolist() for c in ("total_kw", "ac_kw", "light_kw", "plug_kw")}}
prof = wkd.groupby(wkd.index.hour)[["total_kw", "ac_kw"]].mean()
res["lunch_effect"] = {"total_11h": float(prof.total_kw[11]), "total_12h": float(prof.total_kw[12]), "total_13h": float(prof.total_kw[13]), "ac_11h": float(prof.ac_kw[11]), "ac_12h": float(prof.ac_kw[12]), "ac_13h": float(prof.ac_kw[13])}
print("\nshares:", {k: round(v, 1) for k, v in res["load_shares"]["overall_%"].items()}, "| lunch:", {k: round(v) for k, v in res["lunch_effect"].items()})
os.makedirs(os.path.dirname(a.out), exist_ok=True); json.dump(res, open(a.out, "w"), indent=1, default=lambda o: float(o) if isinstance(o, (np.floating, np.integer)) else str(o)); print("\nwrote", a.out)
