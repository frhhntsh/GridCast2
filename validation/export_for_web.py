"""Merge results/cubems_results.json (+ results/bdg2_results.json if it exists) into ../public/data/validation.json for the web app."""
import json, os
import numpy as np
H = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(H, "results")
c = json.load(open(os.path.join(R, "cubems_results.json")))
for t in c["gridcast"]["tariffs"].values():                    # keep only what the page draws
    t["monthly"] = {m: {k: round(v, 1) for k, v in x.items()} for m, x in t["monthly"].items()}
out = {"schema_version": 1, "cubems": c, "bdg2": None}
p = os.path.join(R, "bdg2_results.json")
if os.path.exists(p):
    full = json.load(open(p)); S = full["summary"]; good = [b for b in full["buildings"] if b["ok"]]
    cv = np.array([b["h1_w"]["XGBoost"]["CV_RMSE_%"] for b in good]); nv = np.array([b["naive"]["CV_RMSE_%"] for b in good]); use = [b["use"] for b in good]
    nm = np.array([b["h1_w"]["XGBoost"]["NMBE_%"] for b in good]); ok = (cv <= 30) & (np.abs(nm) <= 10)
    tou = lambda k: np.array([b["system"]["tariffs"]["MV ToU"][k] if b["system"]["tariffs"]["MV ToU"][k] is not None else np.nan for b in good], float)
    gen = lambda k: np.array([b["system"]["tariffs"]["MV General"][k] for b in good], float)
    sysf = lambda k: np.array([b["system"][k] for b in good], float)
    S["by_use_table"] = {u: {"n": int(sum(1 for x in use if x == u)), "cv_median": float(np.median(cv[[x == u for x in use]])), "pass_pct": float(ok[[x == u for x in use]].mean() * 100),
                             "md_err_median": float(np.nanmedian(tou("MD_error_mean_%")[[x == u for x in use]])), "bill_err_median": float(np.nanmedian(tou("bill_error_mean_%")[[x == u for x in use]]))} for u in sorted(set(use))}
    S["extra"] = {"beats_naive": int((cv < nv).sum()), "n": len(good), "cv_p10": float(np.percentile(cv, 10)), "cv_p90": float(np.percentile(cv, 90)), "worst_cv": float(cv.max()),
                  "md_tou_p90": float(np.nanpercentile(tou("MD_error_mean_%"), 90)), "bill_tou_p90": float(np.nanpercentile(tou("bill_error_mean_%"), 90)),
                  "alert_recall_median": float(np.nanmedian(tou("peak_recall_%"))), "alert_precision_median": float(np.nanmedian(tou("alert_precision_%"))),
                  "coverage_p10": float(np.percentile(sysf("interval_coverage_%"), 10)), "coverage_p90": float(np.percentile(sysf("interval_coverage_%"), 90)),
                  "dr_realistic_pct_of_bill_median": float(np.nanmedian(tou("dr_realistic_%_of_bill"))),
                  "dr_realistic_over_perfect_median": float(np.nanmedian(tou("dr_saving_realistic_RM") / np.maximum(tou("dr_saving_perfect_RM"), 1))),
                  "failed_ashrae": int((~ok).sum())}
    fail = ~ok; erratic = fail & (nv > 30); shift = fail & ~erratic & (np.abs(nm) > 10); other = fail & ~erratic & ~shift
    gain = (1 - cv / nv) * 100; qs = np.quantile(nv, [0.25, 0.75])
    S["extra"].update({"fail_erratic": int(erratic.sum()), "fail_level_shift": int(shift.sum()), "fail_other": int(other.sum()),
                       "fail_erratic_entertainment": int(sum(1 for i in np.flatnonzero(erratic) if use[i].startswith("Entertainment"))),
                       "gain_calmest_quarter_%": float(np.median(gain[nv <= qs[0]])), "gain_volatile_quarter_%": float(np.median(gain[nv >= qs[1]])),
                       "worse_than_naive": int((cv > nv).sum())}) 
    S["dist"] = {"use": use, "cv": np.round(cv, 2).tolist(), "naive": np.round(nv, 2).tolist()}
    S["protocol"] = "train 2016 → test 2017, hour-ahead; 100 random buildings from the 315 that passed the data-quality screen (Office, Entertainment/public assembly, Lodging/residential; Retail had only 4 and none was drawn)"
    out["bdg2"] = S
live = {}
pm = os.path.join(R, "mid_month_projection.json")
if os.path.exists(pm):
    mm = json.load(open(pm)); live["mid_month"] = {"cutoffs": len(mm), "mean_abs_bill_error_pct": float(np.mean([abs(x["billErr"]) for x in mm])), "mean_abs_peak_error_pct": float(np.mean([abs(x["mdErr"]) for x in mm])),
        "by_dataset": {d: {"cutoffs": len([x for x in mm if x["dataset"] == d]), "bill": float(np.mean([abs(x["billErr"]) for x in mm if x["dataset"] == d])), "peak": float(np.mean([abs(x["mdErr"]) for x in mm if x["dataset"] == d]))} for d in sorted({x["dataset"] for x in mm})}}
pr = os.path.join(R, "rolling_origin_demo.json")
if os.path.exists(pr): live["rolling_origin"] = json.load(open(pr))
pp = os.path.join(R, "js_vs_xgboost_parity.json")
if os.path.exists(pp):
    par = json.load(open(pp)); par.pop("rows", None); live["parity"] = par
if live: out["live"] = live
dst = os.path.join(H, "..", "public", "data", "validation.json")
json.dump(out, open(dst, "w"), separators=(",", ":"), default=lambda o: float(o) if hasattr(o, "__float__") else str(o)); print("wrote", os.path.normpath(dst), round(os.path.getsize(dst) / 1024), "KB | bdg2 included:", out["bdg2"] is not None)
if out["bdg2"]: print(json.dumps(out["bdg2"]["extra"], indent=0)[:700]); print(out["bdg2"]["by_use_table"])
