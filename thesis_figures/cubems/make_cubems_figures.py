"""CU-BEMS (Bangkok office building) – thesis figures for the real-building validation.
Run:   python thesis_figures/cubems/make_cubems_figures.py          (needs validation/data/cubems_hourly.csv and validation/results/cubems_results.json)

It re-trains the three models on the building (≈20 s) with exactly the settings of validation/validate_cubems.py, so the figures
are reproducible, and it reads the remaining numbers (peak/bill/alerts/savings, history curve, zero-shot test) from the results JSON.
Protocol: train 2018-07-01 → 2019-06-30, test 2019-07-01 → 2019-10-22 (hour-ahead).
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from _common import *
sys.path.insert(0, str(ROOT / "validation"))
import validate_building as vb
from sklearn.metrics import precision_recall_fscore_support, confusion_matrix

setup_style()
raw = pd.read_csv(ROOT / "validation" / "data" / "cubems_hourly.csv", parse_dates=["timestamp"], index_col="timestamp")
R = json.load(open(ROOT / "validation" / "results" / "cubems_results.json"))
y = raw["total_kw"].where(raw["valid_share"] > 0.9)
TRAIN_END, TEST_START, TEST_END = pd.Timestamp("2019-06-30 23:00"), pd.Timestamp("2019-07-01 00:00"), pd.Timestamp("2019-10-22 12:00")
d = vb.make_features(y, H=1); feats = [c for c in d.columns if c != "load"]; d = d.dropna()
tr, te = d[:TRAIN_END], d[TEST_START:TEST_END]
print("re-training on the building:", len(tr), "train hours,", len(te), "test hours …")
preds, fitted = vb.fit_all(tr, te, feats); yt = te["load"]
A = R["accuracy"]; chk = vb.evaluate(yt, preds["XGBoost"])["CV_RMSE_%"]
if abs(chk - A["XGBoost"]["CV_RMSE_%"]) > 0.3: print(f"WARNING: re-trained CV(RMSE) {chk:.2f}% differs from the saved results {A['XGBoost']['CV_RMSE_%']:.2f}% (different library versions?)")
q = vb.interval_quantiles(tr, feats); THR = float(np.quantile(tr["load"], 0.90))
F = Figures(Path(__file__).resolve().parent / "figures", "CU-BEMS (Bangkok office building) – real-building validation figures")
ok = raw.dropna(subset=["total_kw"]); wkd = ok[ok.index.dayofweek < 5]
MODELS = ["XGBoost", "LightGBM", "CatBoost", "Blend"]; BASE = ["Naive (lag-1)", "Seasonal naive (lag-24)", "Seasonal naive (lag-168)"]
X = A["XGBoost"]; N = A["Naive (lag-1)"]; G = R["gridcast"]; ToU, Gen = G["tariffs"]["MV ToU"], G["tariffs"]["MV General"]

# ---------------------------------------------------------------- 01 load profile (what the building does)
prof = wkd.groupby(wkd.index.hour)[["ac_kw", "light_kw", "plug_kw", "total_kw"]].mean()
fig, ax = plt.subplots(figsize=(12, 5.5)); ax.stackplot(prof.index, prof.ac_kw, prof.light_kw, prof.plug_kw, labels=["Aircond", "Lighting", "Plug loads"], colors=[ORANGE, SKY, "#B9A8F5"], alpha=0.9)
ax.plot(prof.index, prof.total_kw, color=NAVY, lw=2); ax.set_xlabel("Hour of day (weekdays)"); ax.set_ylabel("Average load (kW)"); ax.set_xticks(range(0, 24, 2)); ax.set_title("Where the building's electricity goes (CU-BEMS, weekday average)")
ax.set_ylim(0, prof.total_kw.max() * 1.4)
ax.annotate(f"aircond drops at lunch\n{prof.ac_kw[11]:.0f} → {prof.ac_kw[12]:.0f} kW", xy=(12, prof.total_kw[12]), xytext=(4.6, prof.total_kw.max() * 1.2), arrowprops=dict(arrowstyle="->", color=NAVY), fontsize=11, fontweight="bold")
ax.annotate(f"snap-back: {prof.total_kw[13]:.0f} kW at 1 PM\n(11 AM: {prof.total_kw[11]:.0f} kW)", xy=(13, prof.total_kw[13]), xytext=(14.6, prof.total_kw.max() * 1.2), arrowprops=dict(arrowstyle="->", color=NAVY), fontsize=11, fontweight="bold"); ax.legend(loc="upper left", fontsize=10)
sh = R["load_shares"]["overall_%"]
F.save(fig, "01_Load_Profile_and_Shares.png", f"Average weekday load profile of the 7-storey Bangkok office building (CU-BEMS). Over the whole period the aircond accounts for {sh['ac_kw']:.1f}% of electricity, lighting {sh['light_kw']:.1f}% and plug loads {sh['plug_kw']:.1f}%. At lunch the aircond falls from {prof.ac_kw[11]:.0f} to {prof.ac_kw[12]:.0f} kW and the whole building then rebounds to {prof.total_kw[13]:.0f} kW at 13:00, above its 11:00 level of {prof.total_kw[11]:.0f} kW — a real example of the rebound (snap-back) effect.")

# ---------------------------------------------------------------- 02 heatmap
piv = ok.pivot_table(index=ok.index.dayofweek, columns=ok.index.hour, values="total_kw", aggfunc="mean"); piv.index = DAYS
fig, ax = plt.subplots(figsize=(12, 4.8)); sns.heatmap(piv, cmap="YlOrRd", cbar_kws={"label": "Average load (kW)"}, ax=ax); ax.set_xlabel("Hour of day"); ax.set_ylabel("Day of week"); ax.set_title("Average load by day of week and hour (CU-BEMS)")
F.save(fig, "02_Load_Heatmap.png", f"Average building load by day of week and hour (complete hours, Jul 2018 – Oct 2019). Weekdays show a sharp 08:00 start-up and a lunch dip; weekends stay near the night-time base load ({piv.loc[['Sat','Sun']].values.mean():.0f} kW vs {piv.loc[DAYS[:5]].values.mean():.0f} kW on weekdays).")

# ---------------------------------------------------------------- 03 accuracy vs baselines, with ASHRAE limits
names = MODELS + BASE
fig, axes = plt.subplots(2, 2, figsize=(14, 9)); fig.suptitle("Hour-ahead accuracy on the unseen test months (CU-BEMS)", fontsize=16, fontweight="bold")
for ax, (col, title, fmt) in zip(axes.ravel(), [("CV_RMSE_%", "CV(RMSE), % — lower is better", "{:.1f}"), ("NMBE_%", "NMBE (bias), %", "{:+.2f}"), ("MAE", "MAE, kW — lower is better", "{:.1f}"), ("MAPE_%", "MAPE, % — lower is better", "{:.1f}")]):
    vals = [A[n][col] for n in names]; bars = ax.bar(range(len(names)), vals, color=[MODEL_COL[n] for n in names]); ax.set_xticks(range(len(names))); ax.set_xticklabels(["XGBoost", "LightGBM", "CatBoost", "Blend", "Naive\nlag-1", "Naive\nlag-24", "Naive\nlag-168"], fontsize=10); ax.set_title(title)
    lo, hi = min(0, min(vals)) * 1.2, max(vals) * 1.18; ax.set_ylim(lo, hi if col != "NMBE_%" else max(12, hi))
    if col == "CV_RMSE_%": ax.axhline(30, color=RED, ls="--", lw=2); ax.text(-0.4, 31.5, "ASHRAE G14 limit 30%", color=RED, ha="left", fontsize=10, fontweight="bold")
    if col == "NMBE_%": [ax.axhline(v, color=RED, ls="--", lw=2) for v in (-10, 10)]; ax.text(-0.4, 10.5, "limit ±10%", color=RED, ha="left", fontsize=10, fontweight="bold")
    bar_labels(ax, bars, fmt, fontsize=10)
F.save(fig, "03_Accuracy_vs_Baselines.png", f"Accuracy of the models trained on this building's own first year and tested on the unseen months (hour-ahead). XGBoost: CV(RMSE) {X['CV_RMSE_%']:.1f}% and NMBE {X['NMBE_%']:+.2f}%, inside the ASHRAE Guideline 14 hourly limits (30% / ±10%); repeating the last hour gives {N['CV_RMSE_%']:.1f}%. All four ML variants pass; none of the naive baselines do.")

# ---------------------------------------------------------------- 04 scatter, 05 residuals
p = preds["XGBoost"]
fig, ax = plt.subplots(figsize=(7.5, 7.5)); ax.scatter(yt, p, alpha=0.2, s=14, color=ORANGE); lim = [0, max(yt.max(), p.max()) * 1.03]; ax.plot(lim, lim, "k--", lw=2); ax.set_xlim(lim); ax.set_ylim(lim)
ax.set_xlabel("Actual load (kW)"); ax.set_ylabel("Predicted load (kW)"); ax.set_title("Actual vs predicted (XGBoost, CU-BEMS)"); ax.text(0.04, 0.94, f"R² = {X['R2']:.3f}\nCV(RMSE) = {X['CV_RMSE_%']:.1f}%", transform=ax.transAxes, va="top", bbox=dict(boxstyle="round", fc="white", ec=GREY))
F.save(fig, "04_Scatter_Actual_vs_Pred.png", f"Actual vs XGBoost-predicted hourly load on {len(yt):,} unseen test hours; R² = {X['R2']:.3f}.")
err = yt.values - p
fig, ax = plt.subplots(figsize=(10, 5)); ax.hist(err, bins=60, color=PURPLE, alpha=0.8, edgecolor="white"); ax.axvline(0, color=RED, ls="--", lw=2); ax.axvline(err.mean(), color=NAVY, lw=2, label=f"mean {err.mean():+.1f} kW")
ax.set_xlabel("Error = actual − forecast (kW)"); ax.set_ylabel("Hours"); ax.set_title("Error distribution (XGBoost, CU-BEMS)"); ax.legend()
F.save(fig, "05_Error_Distribution.png", f"Hour-ahead forecast errors on the test months: mean {err.mean():+.1f} kW, standard deviation {err.std():.1f} kW, 95% of errors within ±{np.percentile(np.abs(err), 95):.0f} kW. The long tail comes from the 08:00 start-up ramp.")

# ---------------------------------------------------------------- 06 one week with the 90% range
lo_b, hi_b = p * (1 + q[0]), p * (1 + q[1]); cov = ((yt.values >= lo_b) & (yt.values <= hi_b)).mean() * 100
start = next(s for s in pd.date_range("2019-08-05", "2019-10-14", freq="D") if s.dayofweek == 0 and ((te.index >= s) & (te.index < s + pd.Timedelta(days=7))).sum() == 168)
sl = (te.index >= start) & (te.index < start + pd.Timedelta(days=7))
fig, ax = plt.subplots(figsize=(13, 5)); ax.fill_between(te.index[sl], lo_b[sl], hi_b[sl], color=ORANGE, alpha=0.18, label="90% expected range"); ax.plot(te.index[sl], yt[sl], color=NAVY, lw=2, label="Actual"); ax.plot(te.index[sl], p[sl], color=ORANGE, lw=2, ls="--", label="XGBoost forecast")
ax.set_ylabel("Load (kW)"); ax.set_title(f"One week of hour-ahead forecasts ({start:%d %b} – {(start + pd.Timedelta(days=6)):%d %b %Y})"); ax.legend(loc="upper right"); fig.autofmt_xdate()
F.save(fig, "06_Actual_vs_Forecast_Week.png", f"Actual and hour-ahead forecast for one test week ({start:%d–%d %b %Y}). The 90% expected range contained {cov:.1f}% of all {len(yt):,} test hours ({G['interval_coverage_%']:.1f}% in the saved validation run; target 90%).".replace("%d–%d", f"{start.day}–{(start + pd.Timedelta(days=6)).day}"))

# ---------------------------------------------------------------- 07 error by hour, 08 by month
ae = pd.Series(np.abs(err), index=te.index); wk = te.index.dayofweek < 5
fig, ax = plt.subplots(figsize=(11, 5)); ax.plot(range(24), ae[wk].groupby(te.index[wk].hour).mean(), color=ORANGE, lw=3, marker="o", label="Weekdays"); ax.plot(range(24), ae[~wk].groupby(te.index[~wk].hour).mean(), color=NAVY, lw=2.5, marker="s", label="Weekends")
ax.axvspan(8, 18, color=SKY, alpha=0.15); ax.set_xticks(range(24)); ax.set_xlabel("Hour of day"); ax.set_ylabel("Mean absolute error (kW)"); ax.set_title("Where the forecast errs: error by hour of day (XGBoost)"); ax.legend()
wh = ae[wk].groupby(te.index[wk].hour).mean(); sec = wh.drop(range(7, 10)).idxmax(); F.save(fig, "07_Error_By_Hour.png", f"Mean absolute error by hour of day. On weekdays the largest error is at {wh.idxmax()}:00 ({wh.max():.0f} kW), when the building starts up, with a second bump at {sec}:00 ({wh[sec]:.0f} kW) when the aircond comes back after the lunch dip; weekend errors stay small. This is why peak alerts under a flat (all-hours) tariff are harder than under a time-of-use tariff.")
mon = pd.DataFrame({"mae": ae, "se": err ** 2, "y": yt}).groupby(te.index.to_period("M")).agg(mae=("mae", "mean"), rmse=("se", lambda s: np.sqrt(s.mean())), y=("y", "mean")); mon["cv"] = mon.rmse / mon.y * 100
fig, axes = plt.subplots(1, 2, figsize=(12, 4.5)); lab = [str(m) for m in mon.index]
b1 = axes[0].bar(lab, mon.mae, color=GREEN); axes[0].set_title("Monthly MAE (kW)"); bar_labels(axes[0], b1, "{:.1f}"); b2 = axes[1].bar(lab, mon.cv, color=PURPLE); axes[1].set_title("Monthly CV(RMSE) (%)"); bar_labels(axes[1], b2, "{:.1f}")
axes[0].set_ylim(0, mon.mae.max() * 1.2); axes[1].set_ylim(0, mon.cv.max() * 1.2); axes[1].axhline(30, color=RED, ls="--"); axes[1].text(len(lab) - 0.5, 28.5, "G14 limit 30%", ha="right", color=RED, fontsize=9)
F.save(fig, "08_Monthly_Error.png", f"Monthly error of the XGBoost forecast on the test months (October covers only 1–22 October). CV(RMSE) ranges from {mon.cv.min():.1f}% to {mon.cv.max():.1f}%, always inside the 30% limit.")

# ---------------------------------------------------------------- 09 peak detection, 10 confusion
yp = yt.values >= THR; PM = {}
for m in MODELS:
    pr, rc, f1, _ = precision_recall_fscore_support(yp, preds[m] >= THR, average="binary", zero_division=0); PM[m] = (pr, rc, f1)
fig, ax = plt.subplots(figsize=(10, 6)); w = 0.26; xs = np.arange(len(MODELS))
for k, (lab_, col) in enumerate([("Precision", ORANGE), ("Recall", NAVY), ("F1-score", BLUE)]):
    bars = ax.bar(xs + (k - 1) * w, [PM[m][k] for m in MODELS], w, label=lab_, color=col); bar_labels(ax, bars, "{:.2f}", fontsize=10)
ax.set_xticks(xs); ax.set_xticklabels(MODELS); ax.set_ylim(0, 1.12); ax.legend(loc="lower right"); ax.set_title(f"Peak-hour detection (≥ {THR:.0f} kW, training-period 90th percentile)")
F.save(fig, "09_Peak_Detection.png", f"Detection of peak hours (load ≥ {THR:.0f} kW, the 90th percentile of the training period). XGBoost: precision {PM['XGBoost'][0]:.2f}, recall {PM['XGBoost'][1]:.2f}, F1 {PM['XGBoost'][2]:.2f}.")
cm = confusion_matrix(yp, p >= THR)
fig, ax = plt.subplots(figsize=(6.5, 5.5)); sns.heatmap(cm, annot=[[f"{v:,}\n({v / cm[i].sum() * 100:.1f}% of row)" for v in r] for i, r in enumerate(cm)], fmt="", cmap="Blues", cbar=False, xticklabels=["Predicted normal", "Predicted peak"], yticklabels=["Actual normal", "Actual peak"], ax=ax); ax.set_title("Peak-hour confusion matrix (XGBoost)")
F.save(fig, "10_Confusion_Matrix.png", f"Confusion matrix for peak-hour detection: {cm[1,1]:,} of {cm[1].sum():,} peak hours found; {cm[0,1]:,} normal hours flagged as peak.")

# ---------------------------------------------------------------- 11 feature importance of the model trained on this building
imp = pd.Series(fitted["XGBoost"].feature_importances_, index=feats).sort_values().tail(12)
fig, ax = plt.subplots(figsize=(10, 6.5)); bars = ax.barh(range(len(imp)), imp.values * 100, color=[ORANGE if i == len(imp) - 1 else "#9DB4D3" for i in range(len(imp))]); ax.set_yticks(range(len(imp))); ax.set_yticklabels([FEATURE_NAMES.get(k, k) for k in imp.index])
ax.set_xlabel("Importance (share of total gain, %)"); ax.set_xlim(0, imp.max() * 115); ax.set_title("Feature importance of the XGBoost model trained on this building")
for b, v in zip(bars, imp.values * 100): ax.text(v + imp.max() * 1.0, b.get_y() + b.get_height() / 2, f"{v:.1f}%", va="center", fontweight="bold")
t3 = imp.sort_values(ascending=False).index[:3]; F.save(fig, "11_Feature_Importance.png", f"Feature importance (gain share) of the XGBoost model trained on the building's first year. Top features: {', '.join(FEATURE_NAMES.get(k, k) + f' ({imp[k]*100:.1f}%)' for k in t3)}. No outdoor weather is available in this dataset.")

# ---------------------------------------------------------------- 12 monthly peak (MD) actual vs forecast, both tariffs
fig, axes = plt.subplots(1, 2, figsize=(13, 5))
for ax, (tn, t) in zip(axes, [("MV ToU", ToU), ("MV General", Gen)]):
    mo = list(t["monthly"].items()); xs = np.arange(len(mo)); a_ = [v["actual_md"] for _, v in mo]; f_ = [v["forecast_md"] for _, v in mo]
    b1 = ax.bar(xs - 0.2, a_, 0.4, color=SKY, label="Actual monthly peak"); b2 = ax.bar(xs + 0.2, f_, 0.4, color=ORANGE, label="GridCast forecast"); ax.set_xticks(xs); ax.set_xticklabels([m for m, _ in mo]); ax.set_ylim(0, max(a_ + f_) * 1.38); ax.set_ylabel("kW")
    for i, (x_, y_) in enumerate(zip(a_, f_)): ax.text(i, max(x_, y_) * 1.02, f"{(y_ / x_ - 1) * 100:+.1f}%", ha="center", fontsize=10, fontweight="bold")
    ax.set_title(f"{tn}: mean error {t['MD_error_mean_%']:.1f}% (worst {t['MD_error_max_%']:.1f}%)"); ax.legend(loc="upper right", fontsize=9, ncol=2)
F.save(fig, "12_Monthly_Peak_Actual_vs_Forecast.png", f"Monthly maximum demand (the quantity that sets the TNB peak charge): actual vs GridCast forecast. Under the ToU tariff (peak window 14:00–22:00 weekdays) the mean error is {ToU['MD_error_mean_%']:.1f}% (worst month {ToU['MD_error_max_%']:.1f}%); under the flat MV General tariff it is {Gen['MD_error_mean_%']:.1f}% (worst {Gen['MD_error_max_%']:.1f}%) because the highest peak is the 08:00 start-up ramp.")

# ---------------------------------------------------------------- 13 bills + alerts
fig, axes = plt.subplots(1, 2, figsize=(13, 5)); mo = list(ToU["monthly"].items()); xs = np.arange(len(mo))
axes[0].bar(xs - 0.2, [v["actual_bill"] / 1000 for _, v in mo], 0.4, color=SKY, label="Actual bill"); axes[0].bar(xs + 0.2, [v["forecast_bill"] / 1000 for _, v in mo], 0.4, color=ORANGE, label="Forecast bill")
axes[0].set_xticks(xs); axes[0].set_xticklabels([m for m, _ in mo]); axes[0].set_ylabel("RM thousand"); axes[0].set_title(f"Monthly bill, MV ToU (mean error {ToU['bill_error_mean_%']:.2f}%)"); axes[0].legend()
al = [("MV ToU", ToU), ("MV General", Gen)]; xs2 = np.arange(2); w = 0.35
for k, (lab_, key, col) in enumerate([("Caught real new peaks (recall)", "peak_recall_%", NAVY), ("Alerts that were real (precision)", "alert_precision_%", ORANGE)]):
    bars = axes[1].bar(xs2 + (k - 0.5) * w, [t[key] for _, t in al], w, label=lab_, color=col); bar_labels(axes[1], bars, "{:.0f}%", fontsize=10)
axes[1].set_xticks(xs2); axes[1].set_xticklabels([n for n, _ in al]); axes[1].set_ylim(0, 125); axes[1].set_title("Peak alerts (within 3% of the running monthly peak)"); axes[1].legend(loc="upper right", fontsize=9)
F.save(fig, "13_Bill_and_Alerts.png", f"Left: monthly bill (RP4 MV ToU tariff) from the forecast vs the real meter, mean error {ToU['bill_error_mean_%']:.2f}%. Right: peak alerts — under ToU they caught {ToU['peak_recall_%']:.0f}% of real new monthly peaks and {ToU['alert_precision_%']:.0f}% of alerts were real; under the flat tariff {Gen['peak_recall_%']:.0f}% / {Gen['alert_precision_%']:.0f}%.")

# ---------------------------------------------------------------- 14 demand-response savings
fig, ax = plt.subplots(figsize=(9, 5.5)); xs = np.arange(2); w = 0.36
b1 = ax.bar(xs - w / 2, [ToU["dr_saving_realistic_RM"] / 1000, Gen["dr_saving_realistic_RM"] / 1000], w, color=ORANGE, label="Realistic (plan from forecast, applied to real meter)")
b2 = ax.bar(xs + w / 2, [ToU["dr_saving_perfect_RM"] / 1000, Gen["dr_saving_perfect_RM"] / 1000], w, color=SKY, label="Ceiling (perfect forecast)"); ax.set_xticks(xs); ax.set_xticklabels(["MV ToU", "MV General"]); ax.set_ylabel(f"Simulated saving over {ToU['months']} test months (RM thousand)"); ax.set_ylim(0, max(Gen["dr_saving_perfect_RM"], ToU["dr_saving_perfect_RM"]) / 1000 * 1.25)
bar_labels(ax, b1, "{:.1f}", fontsize=11); bar_labels(ax, b2, "{:.1f}", fontsize=11); ax.legend(loc="upper left", fontsize=9); ax.set_title("Simulated demand-response saving: realistic vs perfect forecast")
F.save(fig, "14_Demand_Response_Savings.png", f"Simulated saving from shifting {ToU['dr_flex_kW']:.0f} kW (10% of the peak) of flexible load for 4 hours a day. Under ToU: RM {ToU['dr_saving_realistic_RM']:,.0f} realistic vs RM {ToU['dr_saving_perfect_RM']:,.0f} with a perfect forecast ({ToU['dr_realistic_%_of_bill']:.1f}% of the bill). Under the flat tariff forecast error halves the saving (RM {Gen['dr_saving_realistic_RM']:,.0f} vs RM {Gen['dr_saving_perfect_RM']:,.0f}). These are simulations, not measured savings.")

# ---------------------------------------------------------------- 15 history needed, 16 zero-shot
H = R["history_needed_XGBoost"]; ms = [int(k) for k in H]
fig, ax = plt.subplots(figsize=(9, 5)); ax.plot(ms, [H[str(m)]["CV_RMSE_%"] for m in ms], color=PURPLE, lw=3, marker="o", ms=9)
for m in ms: ax.text(m, H[str(m)]["CV_RMSE_%"] + 0.8, f"{H[str(m)]['CV_RMSE_%']:.1f}%", ha="center", fontweight="bold")
ax.axhline(30, color=RED, ls="--"); ax.text(ms[-1], 28.2, "ASHRAE G14 limit 30%", ha="right", color=RED); ax.set_ylim(0, 33); ax.set_xlabel("Months of training history"); ax.set_ylabel("CV(RMSE) on the test months (%)"); ax.set_title("How much history does a building need? (XGBoost)")
F.save(fig, "15_History_Needed.png", f"Test error as a function of the amount of training history. One month of data gives CV(RMSE) {H['1']['CV_RMSE_%']:.1f}%, three months {H['3']['CV_RMSE_%']:.1f}%, six months {H['6']['CV_RMSE_%']:.1f}% and ten months {H['10']['CV_RMSE_%']:.1f}%; most of the benefit arrives within about 3–6 months.")
Z, ZT = R["zero_shot_SEWA_to_CUBEMS"], R["same_features_trained_on_the_building"]
fig, axes = plt.subplots(1, 2, figsize=(12, 5)); lab = ["SEWA model\napplied as-is", "Same recipe trained\non this building"]
for ax, (col, title, lim) in zip(axes, [("CV_RMSE_%", "CV(RMSE), % — lower is better", 30), ("NMBE_%", "NMBE (bias), %", 10)]):
    vals = [Z[col], ZT[col]]; bars = ax.bar(lab, vals, color=[RED, GREEN]); ax.set_title(title); [ax.axhline(v, color=GREY, ls="--") for v in ([lim] if col == "CV_RMSE_%" else [-lim, lim])]
    ax.set_ylim(min(0, min(vals)) * 1.3, max(max(vals) * 1.25, lim * 1.2)); bar_labels(ax, bars, "{:.1f}" if col == "CV_RMSE_%" else "{:+.2f}", fontsize=12)
F.save(fig, "16_Transfer_SEWA_Model_vs_Own_Building.png", f"A model trained on the SEWA utility data and applied as-is to this building (rescaled to its size) reaches CV(RMSE) {Z['CV_RMSE_%']:.1f}% and bias {Z['NMBE_%']:+.1f}% (R² {Z['R2']:.2f}) and fails the ASHRAE limits; the same recipe trained on the building's own history reaches {ZT['CV_RMSE_%']:.1f}%. The method transfers; the trained model does not — each building needs its own model.")

# ---------------------------------------------------------------- 17 shares supporting the what-if assumptions
S1, S2 = R["load_shares"]["overall_%"], R["load_shares"]["weekday_14_22_%"]
fig, ax = plt.subplots(figsize=(9, 5.5)); xs = np.arange(3); w = 0.36; keys = ["ac_kw", "light_kw", "plug_kw"]
b1 = ax.bar(xs - w / 2, [S1[k] for k in keys], w, color=ORANGE, label="All hours"); b2 = ax.bar(xs + w / 2, [S2[k] for k in keys], w, color=SKY, label="Weekdays 14:00–22:00 (ToU peak window)")
ax.set_xticks(xs); ax.set_xticklabels(["Aircond", "Lighting", "Plug loads"]); ax.set_ylabel("Share of building electricity (%)"); ax.set_ylim(0, 70); bar_labels(ax, b1, "{:.1f}%"); bar_labels(ax, b2, "{:.1f}%"); ax.legend(); ax.set_title("Measured load shares (basis for the what-if lever defaults)")
F.save(fig, "17_Load_Shares.png", f"Measured shares of electricity by end use in the Bangkok office: aircond {S1['ac_kw']:.1f}% of all hours and {S2['ac_kw']:.1f}% in the weekday 14:00–22:00 window; lighting {S1['light_kw']:.1f}% / {S2['light_kw']:.1f}%; plug loads {S1['plug_kw']:.1f}% / {S2['plug_kw']:.1f}%. These support the what-if default of about half the load for the aircond.")

pd.DataFrame(A).T.round(3).to_csv(Path(__file__).resolve().parent / "figures" / "cubems_accuracy_table.csv"); F.finish()
