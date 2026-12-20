"""Export the two built-in demo buildings to ../public/data/demo_datasets.json (hourly, timestamps = hour START).
  sewa   : SEWA utility load 2020-2021 (hour-ending in the workbook -> shifted to hour start), in MW; the app rescales it to the user's building size
  cubems : Chulalongkorn University office, Bangkok (real meter), kW, complete hours only (valid_share > 0.9)
Run:  python export_demo_datasets.py --sewa "<SEWA workbook>"
"""
import argparse, json, os, sys
import numpy as np, pandas as pd
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(H, "..", "pipeline"))
import gridcast_pipeline as gp
ap = argparse.ArgumentParser(); ap.add_argument("--sewa", required=True); a = ap.parse_args()
raw, _ = gp.load_dataset(open(a.sewa, "rb").read()); s = raw["load"].copy(); s.index = s.index - pd.Timedelta(hours=1)
assert s.index[0] == pd.Timestamp("2020-01-01 00:00") and len(s) == 17544 and s.notna().all()
c = pd.read_csv(os.path.join(H, "data", "cubems_hourly.csv"), parse_dates=["timestamp"], index_col="timestamp")
y = c["total_kw"].where(c["valid_share"] > 0.9)[:"2019-10-22 12:00"]
ok = c.dropna(subset=["total_kw"])
shares = {k: float(ok[k].sum() / ok["total_kw"].sum() * 100) for k in ("ac_kw", "light_kw", "plug_kw")}
rnd = lambda v: [None if (x is None or not np.isfinite(x)) else round(float(x), 1) for x in v]
out = {"schema_version": 1, "datasets": [
  {"id": "sewa", "name": "SEWA utility load, rescaled to a building", "unit": "MW", "start": "2020-01-01T00:00", "scale_to_building": True, "values": rnd(s.values),
   "default_present": "2021-10-11T08:00", "source": "SEWA hourly electricity demand 2020–2021 (Jawad et al., 2024, Data in Brief 52)", "weekend_note": "Friday is the quiet day in this data"},
  {"id": "cubems", "name": "Bangkok office building (real meter, CU-BEMS)", "unit": "kW", "start": "2018-07-01T00:00", "scale_to_building": False, "values": rnd(y.values),
   "default_present": "2019-09-02T08:00", "source": "CU-BEMS, Chulalongkorn University (Pintana et al., 2020, Scientific Data 7, 241)", "load_shares_pct": shares}]}
dst = os.path.join(H, "..", "public", "data", "demo_datasets.json"); json.dump(out, open(dst, "w"), separators=(",", ":")); print("wrote", os.path.normpath(dst), round(os.path.getsize(dst) / 1024), "KB |", [(d["id"], len(d["values"]), sum(v is None for v in d["values"])) for d in out["datasets"]])
