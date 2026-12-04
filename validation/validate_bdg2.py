"""Validate GridCast's method across many REAL commercial buildings from the Building Data Genome Project 2 (BDG2).

BDG2 files (REAL data, ~175 MB for electricity) are stored with Git LFS. A plain "Download ZIP" from GitHub only gives 130-byte
pointer stubs. Get the real files with ONE of:
    git lfs install && git clone https://github.com/buds-lab/building-data-genome-project-2.git
    (or download electricity_cleaned.csv, metadata.csv, weather.csv from the repo page / Kaggle ASHRAE GEPIII / Zenodo 3887306)

Usage:
    python validate_bdg2.py --root <path to building-data-genome-project-2>           # whole sample (≈ 10 s per building)
    python validate_bdg2.py --root ... --max-buildings 40 --uses Office Retail         # quicker / narrower

Protocol per building: train on 2016, test on the unseen 2017 (hour-ahead, same features and models as the SEWA demo),
plus a weather ablation (does weather help at 1 h and 24 h ahead?). Writes results/bdg2_results.json.
"""
import argparse, json, os, sys, time
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate_building as vb

HERE = os.path.dirname(os.path.abspath(__file__))
COMMERCIAL = ["Office", "Retail", "Lodging/residential", "Entertainment/public assembly"]
ap = argparse.ArgumentParser()
ap.add_argument("--root", required=True); ap.add_argument("--uses", nargs="+", default=COMMERCIAL)
ap.add_argument("--max-buildings", type=int, default=120); ap.add_argument("--min-complete", type=float, default=0.90)
ap.add_argument("--min-mean-kw", type=float, default=20.0); ap.add_argument("--seed", type=int, default=0)
ap.add_argument("--out", default=os.path.join(HERE, "results", "bdg2_results.json")); a = ap.parse_args()

D = os.path.join(a.root, "data")
for f in ("metadata/metadata.csv", "meters/cleaned/electricity_cleaned.csv", "weather/weather.csv"):
    p = os.path.join(D, f)
    if not os.path.exists(p): sys.exit(f"missing {p}")
    with open(p, "rb") as fh: head = fh.read(60)
    if head.startswith(b"version https://git-lfs"): sys.exit(f"{p} is a Git LFS pointer stub ({os.path.getsize(p)} bytes), not the data. See the instructions at the top of this file.")

meta = pd.read_csv(os.path.join(D, "metadata/metadata.csv"))
elec = pd.read_csv(os.path.join(D, "meters/cleaned/electricity_cleaned.csv"), parse_dates=["timestamp"], index_col="timestamp")
wx = pd.read_csv(os.path.join(D, "weather/weather.csv"), parse_dates=["timestamp"])
print(f"metadata {len(meta)} buildings | electricity meters {elec.shape[1]} | hours {len(elec)}")


def rel_humidity(t, td):   # Magnus formula
    return 100 * np.exp(17.625 * td / (243.04 + td)) / np.exp(17.625 * t / (243.04 + t))


site_wx = {}
for sid, g in wx.groupby("site_id"):
    g = g.drop_duplicates("timestamp").set_index("timestamp").sort_index().reindex(elec.index)
    w = pd.DataFrame({"temp": g["airTemperature"].interpolate(limit=6, limit_direction="both"), "dew": g["dewTemperature"].interpolate(limit=6, limit_direction="both")})
    w["rh"] = rel_humidity(w["temp"], w["dew"]).clip(0, 100); site_wx[sid] = w[["temp", "rh"]]

pool = meta[(meta["primaryspaceusage"].isin(a.uses)) & (meta["building_id"].isin(elec.columns))]
rows = []
for _, r in pool.iterrows():
    s = elec[r["building_id"]]; y16, y17 = s[:"2016-12-31"], s["2017-01-01":]
    if y16.notna().mean() < a.min_complete or y17.notna().mean() < a.min_complete: continue
    if s.mean() < a.min_mean_kw or s.nunique() < 50 or (s.rolling(24 * 14).std() == 0).any(): continue       # dead / flat-lined meters
    if r["site_id"] not in site_wx: continue
    rows.append(r)
cand = pd.DataFrame(rows)
print("buildings passing data-quality screen:", len(cand), cand["primaryspaceusage"].value_counts().to_dict())
cand = cand.sample(min(a.max_buildings, len(cand)), random_state=a.seed) if len(cand) else cand

out, t_start = [], time.time()
for k, (_, r) in enumerate(cand.iterrows(), 1):
    s = elec[r["building_id"]].where(lambda v: v >= 0); W = site_wx[r["site_id"]]; rec = {"building": r["building_id"], "use": r["primaryspaceusage"], "site": r["site_id"], "sqm": r.get("sqm")}
    try:
        res = {}
        for H in (1, 24):
            for wlab, wdf in (("w", W), ("nw", None)):
                if H == 24 and wlab == "w" or H == 1 and wlab == "w" or True:
                    d = vb.make_features(s, H=H, weather=wdf, weekend=(5, 6)).dropna(); feats = [c for c in d.columns if c != "load"]
                    tr, te = d[:"2016-12-31"], d["2017-01-01":]
                    if len(tr) < 3000 or len(te) < 3000: raise ValueError("too few complete rows")
                    models = vb.MODELS if (H == 1 and wlab == "w") else ["XGBoost"]
                    preds, _ = vb.fit_all(tr, te, feats, models)
                    res[f"h{H}_{wlab}"] = {n: vb.evaluate(te["load"], p) for n, p in preds.items()}
                    if H == 1 and wlab == "w":
                        q = vb.interval_quantiles(tr, feats); thr = float(np.quantile(tr["load"], 0.9)); base = vb.evaluate(te["load"], te["lag_1"].values)
                        sc = vb.system_scores(te["load"], preds["XGBoost"], thr, q); sc["tariffs"] = {k2: {kk: vv for kk, vv in v.items() if kk != "monthly"} for k2, v in sc["tariffs"].items()}
                        rec["naive"] = base; rec["system"] = sc
        rec.update(res); rec["ok"] = True
    except Exception as e:  # keep going, report at the end
        rec["ok"] = False; rec["error"] = str(e)[:120]
    out.append(rec)
    if k % 5 == 0 or k == len(cand): print(f"  {k}/{len(cand)} done  ({time.time() - t_start:.0f}s)")

good = [o for o in out if o["ok"]]
def col(path):
    v = []
    for o in good:
        try:
            x = o
            for p in path: x = x[p]
            v.append(x)
        except KeyError: pass
    return np.array(v, float)
summ = {"buildings_tested": len(good), "buildings_failed": len(out) - len(good), "by_use": pd.Series([o["use"] for o in good]).value_counts().to_dict()}
if good:
    for n in vb.MODELS + ["Blend"]:
        cv = col(["h1_w", n, "CV_RMSE_%"]); nm = col(["h1_w", n, "NMBE_%"])
        summ[n] = {"CV_RMSE_median_%": float(np.median(cv)), "CV_RMSE_p25_%": float(np.percentile(cv, 25)), "CV_RMSE_p75_%": float(np.percentile(cv, 75)),
                   "ASHRAE_G14_pass_%": float(np.mean((cv <= 30) & (np.abs(nm) <= 10)) * 100), "NMBE_median_%": float(np.median(nm))}
    summ["naive_lag1"] = {"CV_RMSE_median_%": float(np.median(col(["naive", "CV_RMSE_%"])))}
    wins = pd.Series([min(vb.MODELS, key=lambda n: o["h1_w"][n]["RMSE"]) for o in good]).value_counts().to_dict(); summ["best_model_counts"] = wins
    for H in (1, 24):
        a_, b_ = col([f"h{H}_w", "XGBoost", "CV_RMSE_%"]) if H == 1 else col(["h24_w", "XGBoost", "CV_RMSE_%"]), col([f"h{H}_nw", "XGBoost", "CV_RMSE_%"])
        n_ = min(len(a_), len(b_)); change = (b_[:n_] / a_[:n_] - 1) * 100
        summ[f"weather_effect_h{H}"] = {"median_%_worse_without_weather": float(np.median(change)), "share_of_buildings_helped_%": float(np.mean(change > 0) * 100)}
    summ["system"] = {"peak_hour_F1_median": float(np.median(col(["system", "peak_hour_F1"]))), "interval_coverage_median_%": float(np.median(col(["system", "interval_coverage_%"]))),
                      "MD_error_ToU_median_%": float(np.median(col(["system", "tariffs", "MV ToU", "MD_error_mean_%"]))), "bill_error_ToU_median_%": float(np.median(col(["system", "tariffs", "MV ToU", "bill_error_mean_%"]))),
                      "MD_error_General_median_%": float(np.median(col(["system", "tariffs", "MV General", "MD_error_mean_%"])))}
    print(json.dumps(summ, indent=1))
os.makedirs(os.path.dirname(a.out), exist_ok=True)
json.dump({"summary": summ, "buildings": out}, open(a.out, "w"), indent=1, default=lambda o: float(o) if isinstance(o, (np.floating, np.integer)) else str(o)); print("wrote", a.out)
