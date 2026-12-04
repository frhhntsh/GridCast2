"""CU-BEMS (Chulalongkorn University, Bangkok) -> one hourly building-level table.

Input : the 14 CSV files (2018Floor1.csv … 2019Floor7.csv), 1-minute data, kW per AC unit / lighting / plug load.
Output: data/cubems_hourly.csv   columns: timestamp (hour START), ac_kw, light_kw, plug_kw, total_kw, valid_share
        kW values are the AVERAGE kW over the hour (= kWh in that hour). An hour is NaN unless ALL 7 floors reported it,
        so a truncated file can never silently make the building look smaller.
Known issue handled here: the supplied 2019Floor6.csv is truncated (≈424k of 525,600 rows, ends with a stray "2").
Usage : python prepare_cubems.py --src <folder with the csv files>
"""
import argparse, glob, os, re
import numpy as np, pandas as pd

ap = argparse.ArgumentParser(); ap.add_argument("--src", required=True)
ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "cubems_hourly.csv"))
a = ap.parse_args()
FULL = pd.date_range("2018-07-01 00:00", "2019-12-31 23:00", freq="h")
per_floor = {}   # floor -> DataFrame (ac, light, plug, valid) over FULL
report = []
for f in sorted(glob.glob(os.path.join(a.src, "*Floor*.csv"))):
    hdr = pd.read_csv(f, nrows=0).columns
    kw = [c for c in hdr if c.endswith("(kW)")]
    d = pd.read_csv(f, usecols=["Date"] + kw, dtype={**{c: "float32" for c in kw}, "Date": str})
    d["Date"] = pd.to_datetime(d["Date"], errors="coerce")
    bad = int(d["Date"].isna().sum()); d = d.dropna(subset=["Date"]).set_index("Date")
    cat = {"ac": [c for c in kw if "_AC" in c], "light": [c for c in kw if "Light" in c], "plug": [c for c in kw if "Plug" in c]}
    assert sum(len(v) for v in cat.values()) == len(kw), f"unclassified columns in {f}"
    m = pd.DataFrame({k: d[v].sum(axis=1, min_count=1) for k, v in cat.items()}); m["n"] = d[kw].notna().any(axis=1).astype("float32")
    h = m[["ac", "light", "plug"]].resample("h").mean(); h["valid"] = m["n"].resample("h").mean()
    fl = int(re.search(r"Floor(\d)", f).group(1)); yr = int(os.path.basename(f)[:4])
    per_floor.setdefault(fl, []).append(h)
    expect = 264960 if yr == 2018 else 525600
    report.append((os.path.basename(f), len(d), expect, bad, d.index.max()))
    print(f"{os.path.basename(f):16s} rows {len(d):7d} (expected {expect})  unparsable rows dropped: {bad}  last: {d.index.max()}")
fl_frames = {fl: pd.concat(parts).sort_index().reindex(FULL) for fl, parts in per_floor.items()}
for fl, fr in fl_frames.items(): fr["valid"] = fr["valid"].fillna(0)
out = pd.DataFrame(index=FULL)
for c, name in (("ac", "ac_kw"), ("light", "light_kw"), ("plug", "plug_kw")):
    out[name] = pd.concat({fl: fr[c] for fl, fr in fl_frames.items()}, axis=1).sum(axis=1, skipna=False)   # NaN if any floor is missing
out["valid_share"] = pd.concat({fl: fr["valid"] for fl, fr in fl_frames.items()}, axis=1).min(axis=1)
out["total_kw"] = out[["ac_kw", "light_kw", "plug_kw"]].sum(axis=1, skipna=False); out.index.name = "timestamp"
os.makedirs(os.path.dirname(a.out), exist_ok=True); out.round(3).to_csv(a.out)
ok = out["total_kw"].notna()
print("wrote", a.out, out.shape, "| complete hours:", int(ok.sum()), "| first/last complete:", out.index[ok].min(), "→", out.index[ok].max())
print("hours missing:", int((~ok).sum()), "| after 2019-10-22 missing:", int((~ok & (out.index > '2019-10-22')).sum()))
