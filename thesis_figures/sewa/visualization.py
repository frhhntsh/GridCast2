"""SEWA (demo dataset) – thesis figures 1-7, 9, 10.        Run:  python thesis_figures/sewa/visualization.py   (from anywhere)

Based on the original visualization.py. What changed (so the figures agree with the app and the pipeline):
  * Peak threshold = 90th percentile of the TRAINING year (meta.peak_threshold_mw), as in the app. The original used the 90th
    percentile of the 2021 TEST data, which gives slightly different precision / recall / F1 (XGBoost F1 0.931 vs 0.946).
  * Paths no longer depend on the folder you run it from.  * Monthly MAE uses month names (pandas 3 removed the 'M' alias).
  * seaborn 'palette without hue' warning removed.  * Value labels on the bars; two extra figures (9 week plot, 10 baselines).
Figure 8 (feature importance) is made by feature_importance.py in this folder.
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from _common import *
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score, precision_recall_fscore_support, confusion_matrix

setup_style()
data = load_gridcast_json(); meta = data["meta"]
t0 = pd.date_range(meta["t0_start"], periods=meta["hours"], freq="h")
actual = np.array(data["actual_mw"]); models = ["XGBoost", "CatBoost", "LightGBM"]
fc = {m: np.array(data["forecast_mw"][m]) for m in models}
THR = meta["peak_threshold_mw"]                                  # 90th percentile of the training year (2020)
fig_out = Figures(Path(__file__).resolve().parent / "figures", "SEWA demo dataset – thesis figures (train 2020 → test 2021, hour-ahead)")

# ---------------------------------------------------------------- 1. regression metrics
rows = []
for m in models:
    p = fc[m]; rows.append({"Model": m, "MAE": mean_absolute_error(actual, p), "RMSE": float(np.sqrt(mean_squared_error(actual, p))), "MAPE": float(np.mean(np.abs((actual - p) / actual)) * 100), "R2": r2_score(actual, p)})
M = pd.DataFrame(rows).set_index("Model")
fig, axes = plt.subplots(2, 2, figsize=(14, 10)); fig.suptitle("Model regression metrics (test year 2021, hour-ahead)", fontsize=16, fontweight="bold")
for ax, (col, title, fmt) in zip(axes.ravel(), [("RMSE", "RMSE, MW (lower is better)", "{:.2f}"), ("MAE", "MAE, MW (lower is better)", "{:.2f}"), ("MAPE", "MAPE, % (lower is better)", "{:.2f}"), ("R2", "R² (higher is better; axis starts at 0.99)", "{:.4f}")]):
    bars = ax.bar(M.index, M[col], color=[MODEL_COL[m] for m in M.index]); ax.set_title(title)
    if col == "R2": ax.set_ylim(0.99, 1.001)
    else: ax.set_ylim(0, M[col].max() * 1.15)
    bar_labels(ax, bars, fmt)
fig_out.save(fig, "1_Regression_Metrics.png", f"Regression accuracy of the three gradient-boosting models on the unseen 2021 test year (hour-ahead). XGBoost: MAE {M.loc['XGBoost','MAE']:.2f} MW, RMSE {M.loc['XGBoost','RMSE']:.2f} MW, MAPE {M.loc['XGBoost','MAPE']:.2f}%, R² {M.loc['XGBoost','R2']:.4f}; LightGBM RMSE {M.loc['LightGBM','RMSE']:.2f} MW; CatBoost RMSE {M.loc['CatBoost','RMSE']:.2f} MW. R² panel axis starts at 0.99 because all values are close to 1.")

# ---------------------------------------------------------------- 2. peak detection
act_peak = actual >= THR; P = {}
for m in models:
    pr, rc, f1, _ = precision_recall_fscore_support(act_peak, fc[m] >= THR, average="binary", zero_division=0); P[m] = (pr, rc, f1)
fig, ax = plt.subplots(figsize=(10, 6)); w = 0.26; x = np.arange(len(models))
for k, (lab, col) in enumerate([("Precision", ORANGE), ("Recall", NAVY), ("F1-score", BLUE)]):
    bars = ax.bar(x + (k - 1) * w, [P[m][k] for m in models], w, label=lab, color=col); bar_labels(ax, bars, "{:.3f}", fontsize=10)
ax.set_xticks(x); ax.set_xticklabels(models); ax.set_ylim(0, 1.12); ax.set_ylabel("Score"); ax.legend(loc="lower right")
ax.set_title(f"Peak-hour detection (peak = load ≥ {THR:.0f} MW, the training-year 90th percentile)")
fig_out.save(fig, "2_Peak_Detection_F1.png", f"Detection of peak hours (demand ≥ {THR:.0f} MW, the 90th percentile of the 2020 training year) on the 2021 test year; {act_peak.mean()*100:.1f}% of 2021 hours exceed this threshold because 2021 demand was higher than 2020. XGBoost: precision {P['XGBoost'][0]:.3f}, recall {P['XGBoost'][1]:.3f}, F1 {P['XGBoost'][2]:.3f}.")

# ---------------------------------------------------------------- 3. error distribution
err = actual - fc["XGBoost"]
fig, ax = plt.subplots(figsize=(10, 5)); ax.hist(err, bins=60, color=PURPLE, alpha=0.8, edgecolor="white")
ax.axvline(0, color=RED, ls="--", lw=2); ax.axvline(err.mean(), color=NAVY, lw=2, label=f"mean {err.mean():+.2f} MW")
ax.set_xlabel("Error = actual − forecast (MW)"); ax.set_ylabel("Hours"); ax.set_title("Error distribution (XGBoost, 2021)"); ax.legend()
fig_out.save(fig, "3_Error_Distribution.png", f"Distribution of hour-ahead forecast errors (actual − XGBoost forecast) over 8,760 test hours: mean {err.mean():+.2f} MW (bias), standard deviation {err.std():.2f} MW, 95% of errors within ±{np.percentile(np.abs(err), 95):.1f} MW.")

# ---------------------------------------------------------------- 4. scatter
fig, ax = plt.subplots(figsize=(8, 8)); ax.scatter(actual, fc["XGBoost"], alpha=0.12, color=ORANGE, s=14)
lo, hi = actual.min(), actual.max(); ax.plot([lo, hi], [lo, hi], "k--", lw=2); ax.set_xlabel("Actual load (MW)"); ax.set_ylabel("Predicted load (MW)")
ax.set_title("Actual vs predicted load (XGBoost, 2021)"); ax.text(0.04, 0.94, f"R² = {M.loc['XGBoost','R2']:.4f}\nRMSE = {M.loc['XGBoost','RMSE']:.1f} MW", transform=ax.transAxes, va="top", bbox=dict(boxstyle="round", fc="white", ec=GREY))
fig_out.save(fig, "4_Scatter_Actual_vs_Pred.png", f"Actual vs XGBoost-predicted hourly load for the 2021 test year (8,760 points); the dashed line is perfect prediction. R² = {M.loc['XGBoost','R2']:.4f}.")

# ---------------------------------------------------------------- 5. monthly MAE
mae_m = pd.Series(np.abs(err)).groupby(t0.month).mean()
fig, ax = plt.subplots(figsize=(12, 4.5)); bars = ax.bar([MONTHS[i - 1] for i in mae_m.index], mae_m.values, color=GREEN)
ax.axhline(np.abs(err).mean(), color=NAVY, ls="--", label=f"year average {np.abs(err).mean():.1f} MW"); ax.set_ylabel("MAE (MW)"); ax.set_xlabel("Month of 2021"); ax.set_title("Monthly mean absolute error (XGBoost)"); ax.legend(); bar_labels(ax, bars, "{:.1f}", fontsize=10)
fig_out.save(fig, "5_Monthly_MAE.png", f"Monthly MAE of the XGBoost forecast in 2021. Lowest in {MONTHS[mae_m.idxmin()-1]} ({mae_m.min():.1f} MW), highest in {MONTHS[mae_m.idxmax()-1]} ({mae_m.max():.1f} MW). The three highest months are {', '.join(MONTHS[i-1] for i in mae_m.sort_values(ascending=False).index[:3])}; the cause was not investigated (error grows with load level, which is higher in the warm months).")

# ---------------------------------------------------------------- 6. confusion matrix
cm = confusion_matrix(act_peak, fc["XGBoost"] >= THR)
fig, ax = plt.subplots(figsize=(6.5, 5.5)); sns.heatmap(cm, annot=[[f"{v:,}\n({v / cm[i].sum() * 100:.1f}% of row)" for v in r] for i, r in enumerate(cm)], fmt="", cmap="Blues", cbar=False, xticklabels=["Predicted normal", "Predicted peak"], yticklabels=["Actual normal", "Actual peak"], ax=ax)
ax.set_title("Peak-hour confusion matrix (XGBoost)")
fig_out.save(fig, "6_Confusion_Matrix.png", f"Confusion matrix for peak-hour detection (XGBoost, threshold {THR:.0f} MW = 2020 training-year 90th percentile; {act_peak.mean()*100:.1f}% of 2021 hours are above it): {cm[1,1]:,} of {cm[1].sum():,} true peak hours were found (recall {cm[1,1]/cm[1].sum():.3f}); {cm[0,1]:,} normal hours were wrongly flagged (precision {cm[1,1]/(cm[1,1]+cm[0,1]):.3f}).")

# ---------------------------------------------------------------- 7. heatmap
piv = pd.DataFrame({"load": actual}, index=t0).pivot_table(index=t0.dayofweek, columns=t0.hour, values="load", aggfunc="mean"); piv.index = DAYS
fig, ax = plt.subplots(figsize=(12, 5)); sns.heatmap(piv, cmap="YlOrRd", cbar_kws={"label": "Average load (MW)"}, ax=ax); ax.set_xlabel("Hour of day"); ax.set_ylabel("Day of week"); ax.set_title("Average load by day of week and hour (SEWA, 2021)")
fig_out.save(fig, "7_Load_Heatmap.png", f"Average SEWA load by day of week and hour in 2021. Demand peaks around 14:00 and is lowest around 06:00; Friday is clearly lower than the other days ({piv.loc['Fri'].mean():.0f} MW vs {piv.drop('Fri').values.mean():.0f} MW for the rest), which is why the model uses a Friday feature.")

# ---------------------------------------------------------------- 9. one week with the 90% range
q = data["rel_q"]["XGBoost"]; lo_b, hi_b = fc["XGBoost"] * (1 + q[4]), fc["XGBoost"] * (1 + q[94]); cov = (actual >= lo_b) & (actual <= hi_b)
s = pd.Timestamp("2021-06-14"); sl = (t0 >= s) & (t0 < s + pd.Timedelta(days=7))
fig, ax = plt.subplots(figsize=(13, 5)); ax.fill_between(t0[sl], lo_b[sl], hi_b[sl], color=ORANGE, alpha=0.18, label="90% expected range"); ax.plot(t0[sl], actual[sl], color=NAVY, lw=2, label="Actual"); ax.plot(t0[sl], fc["XGBoost"][sl], color=ORANGE, lw=2, ls="--", label="XGBoost forecast")
ax.set_ylabel("Load (MW)"); ax.set_title("One week of hour-ahead forecasts (14–20 June 2021)"); ax.legend(loc="lower right"); fig.autofmt_xdate()
fig_out.save(fig, "9_Actual_vs_Forecast_Week.png", f"Actual and XGBoost hour-ahead forecast for one week (14–20 June 2021) with the 90% expected range. Over the whole 2021 test year the range contained the actual load {cov.mean()*100:.1f}% of the time (target 90%).")

# ---------------------------------------------------------------- 10. baselines
T = data["benchmark"]["test"]; names = ["XGBoost", "LightGBM", "CatBoost", "Blend (XGBoost + LightGBM)", "Naive (lag-1)", "Seasonal naive (lag-24)", "Seasonal naive (lag-168)"]
fig, axes = plt.subplots(1, 2, figsize=(14, 5.5))
for ax, col in zip(axes, ["MAE", "RMSE"]):
    vals = [T[n][col] for n in names]; bars = ax.barh(range(len(names)), vals, color=[MODEL_COL.get(n.split(" (")[0] if n.startswith("Blend") else n, GREY) for n in names])
    ax.set_yticks(range(len(names))); ax.set_yticklabels(names); ax.invert_yaxis(); ax.set_title(f"{col} (MW, lower is better)"); ax.set_xlim(0, max(vals) * 1.15)
    for b, v in zip(bars, vals): ax.text(v + max(vals) * 0.01, b.get_y() + b.get_height() / 2, f"{v:.1f}", va="center", fontweight="bold")
fig_out.save(fig, "10_Baseline_Comparison.png", f"Machine-learning models vs naive baselines on the 2021 test year. XGBoost RMSE {T['XGBoost']['RMSE']:.1f} MW vs {T['Naive (lag-1)']['RMSE']:.1f} MW for repeating the last hour and {T['Seasonal naive (lag-24)']['RMSE']:.1f} MW for repeating the same hour yesterday.")

fig_out.finish()
