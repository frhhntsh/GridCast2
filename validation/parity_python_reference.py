"""Python (XGBoost) reference for the in-browser model.  Writes fixtures + reference numbers that tests/js_parity.mjs compares against.

    python validation/parity_python_reference.py --bdg2 <folder with metadata.csv + electricity_cleaned.csv> --out /tmp/parity

Protocol (same for JS and Python): hourly series, features = lags 1,2,3,24,48,168 (H=1) or 24,48,168 (H=24), rolling stats, calendar;
chronological split 70% train / 30% test; XGBoost default parameters of validation/validate_building.py.
Datasets: the two built-in demo buildings + N random real BDG2 buildings that pass the data-quality screen.
"""
import argparse, json, os, sys, warnings
import numpy as np, pandas as pd
warnings.filterwarnings("ignore")
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H)
import validate_building as vb
ap = argparse.ArgumentParser(); ap.add_argument("--bdg2", default=None); ap.add_argument("--out", default="/tmp/parity"); ap.add_argument("--n", type=int, default=12); ap.add_argument("--seed", type=int, default=7); a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
series = {}
for d in json.load(open(os.path.join(H, "..", "public", "data", "demo_datasets.json")))["datasets"]:
    idx = pd.date_range(d["start"], periods=len(d["values"]), freq="h"); series[d["id"]] = pd.Series([np.nan if v is None else v for v in d["values"]], index=idx)
if a.bdg2:
    meta = pd.read_csv(os.path.join(a.bdg2, "metadata.csv")); el = pd.read_csv(os.path.join(a.bdg2, "electricity_cleaned.csv"), parse_dates=["timestamp"], index_col="timestamp")
    pool = meta[meta["primaryspaceusage"].isin(["Office", "Retail", "Lodging/residential", "Entertainment/public assembly"]) & meta["building_id"].isin(el.columns)]
    cand = [r["building_id"] for _, r in pool.iterrows() if el[r["building_id"]][:"2016-12-31"].notna().mean() >= .9 and el[r["building_id"]]["2017-01-01":].notna().mean() >= .9
            and el[r["building_id"]].mean() >= 20 and el[r["building_id"]].nunique() >= 50 and not (el[r["building_id"]].rolling(24 * 14).std() == 0).any()]
    for b in list(np.random.default_rng(a.seed).choice(cand, a.n, replace=False)): series["bdg2_" + b] = el[b]
ref = {}
for name, s in series.items():
    json.dump({"start": str(s.index[0]), "values": [None if not np.isfinite(v) else round(float(v), 2) for v in s.values]}, open(os.path.join(a.out, f"{name}.json"), "w")); ref[name] = {}
    for Hh in (1, 24):
        d = vb.make_features(s, H=Hh).dropna(); feats = [c for c in d.columns if c != "load"]; k = int(len(d) * 0.7); tr, te = d.iloc[:k], d.iloc[k:]
        p = vb.build_model("XGBoost", vb.PARAMS["XGBoost"]).fit(tr[feats], tr["load"]).predict(te[feats]); nv = te["lag_1"].values if Hh == 1 else te["lag_24"].values
        ref[name][f"H{Hh}"] = {"xgb": vb.evaluate(te["load"], p), "naive": vb.evaluate(te["load"], nv), "n_train": len(tr), "n_test": len(te)}
    print(f"{name:34s} H1 xgb {ref[name]['H1']['xgb']['CV_RMSE_%']:.2f}%  H24 xgb {ref[name]['H24']['xgb']['CV_RMSE_%']:.2f}%")
json.dump(ref, open(os.path.join(a.out, "python_ref.json"), "w"), indent=1); print("wrote", a.out)
