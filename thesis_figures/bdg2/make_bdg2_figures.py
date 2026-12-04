"""BDG2 (100 real commercial buildings) – thesis figures for the multi-building validation.
Run:   python thesis_figures/bdg2/make_bdg2_figures.py        (reads validation/results/bdg2_results.json — no raw data needed, runs in seconds)

Protocol (validation/validate_bdg2.py): each building is modelled separately — trained on 2016, tested on the unseen 2017, hour-ahead;
100 random buildings from the 315 that passed the data-quality screen. Also writes bdg2_building_metrics.csv (one row per building),
bdg2_model_summary.csv and bdg2_failures.csv for the appendix.
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from _common import *

setup_style()
R = json.load(open(ROOT / "validation" / "results" / "bdg2_results.json")); B = [b for b in R["buildings"] if b["ok"]]; n = len(B)
MODELS = ["XGBoost", "LightGBM", "CatBoost", "Blend"]; USE_COL = {"Office": ORANGE, "Entertainment/public assembly": PURPLE, "Lodging/residential": SKY, "Retail": GREEN}
F = Figures(Path(__file__).resolve().parent / "figures", f"BDG2 – validation across {n} real commercial buildings")
uses = np.array([b["use"] for b in B])
cv = {m: np.array([b["h1_w"][m]["CV_RMSE_%"] for b in B]) for m in MODELS}; nm = {m: np.array([b["h1_w"][m]["NMBE_%"] for b in B]) for m in MODELS}
naive = np.array([b["naive"]["CV_RMSE_%"] for b in B]); ok = {m: (cv[m] <= 30) & (np.abs(nm[m]) <= 10) for m in MODELS}
best = np.array([min(["XGBoost", "LightGBM", "CatBoost"], key=lambda m: b["h1_w"][m]["RMSE"]) for b in B])
tou = lambda k: np.array([b["system"]["tariffs"]["MV ToU"][k] if b["system"]["tariffs"]["MV ToU"][k] is not None else np.nan for b in B], float)
gen = lambda k: np.array([b["system"]["tariffs"]["MV General"][k] if b["system"]["tariffs"]["MV General"][k] is not None else np.nan for b in B], float)
sysf = lambda k: np.array([b["system"][k] for b in B], float)
x = cv["XGBoost"]; gain = (1 - x / naive) * 100; CAP = 40

# ---------------------------------------------------------------- 01 error distribution by model
fig, ax = plt.subplots(figsize=(10, 6)); data = [np.minimum(cv[m], CAP + 1) for m in MODELS] + [np.minimum(naive, CAP + 1)]; labels = MODELS + ["Naive\nlast hour"]
bp = ax.boxplot(data, patch_artist=True, widths=0.55, medianprops=dict(color=NAVY, lw=2.5), flierprops=dict(marker="o", ms=4, alpha=0.5))
for patch, col in zip(bp["boxes"], [MODEL_COL[m] for m in MODELS] + [GREY]): patch.set_facecolor(col); patch.set_alpha(0.85)
ax.axhline(30, color=RED, ls="--", lw=2); ax.text(0.55, 31, "ASHRAE G14 limit 30%", color=RED, fontweight="bold"); ax.set_xticklabels(labels); ax.set_ylim(0, CAP + 3); ax.set_ylabel("Hourly CV(RMSE) per building (%)")
ax.set_title(f"Hour-ahead error across {n} real buildings (2017 test year)")
for i, d_ in enumerate(data, 1): ax.text(i, np.median(d_) + 1.2, f"{np.median(d_):.1f}", ha="center", fontsize=10, fontweight="bold", color=NAVY)
F.save(fig, "01_Error_Distribution_by_Model.png", f"Distribution of hourly CV(RMSE) over {n} buildings (each trained on 2016, tested on 2017). Median: XGBoost {np.median(cv['XGBoost']):.1f}%, LightGBM {np.median(cv['LightGBM']):.1f}%, CatBoost {np.median(cv['CatBoost']):.1f}%, naive last-hour guess {np.median(naive):.1f}%. Values above {CAP}% are drawn at the top of the axis.")

# ---------------------------------------------------------------- 02 ECDF
fig, ax = plt.subplots(figsize=(9.5, 6)); xs = np.linspace(0, CAP, 400)
for lab, v, col, ls in [("XGBoost", cv["XGBoost"], ORANGE, "-"), ("CatBoost", cv["CatBoost"], SKY, "-"), ("LightGBM", cv["LightGBM"], PURPLE, "-"), ("Naive last-hour guess", naive, GREY, "--")]:
    ax.plot(xs, [(v <= t).mean() * 100 for t in xs], color=col, lw=3, ls=ls, label=f"{lab}  ({(v <= 30).mean() * 100:.0f}% ≤ 30%)")
ax.axvline(30, color=RED, ls="--", lw=2); ax.set_xlabel("Hourly CV(RMSE) (%)"); ax.set_ylabel("Share of buildings with error ≤ x (%)"); ax.set_xlim(0, CAP); ax.set_ylim(0, 102); ax.legend(loc="lower right"); ax.set_title("Cumulative distribution of building errors")
F.save(fig, "02_Cumulative_Error_Distribution.png", f"Cumulative share of buildings by hourly CV(RMSE). {ok['XGBoost'].mean()*100:.0f}% of buildings pass the ASHRAE Guideline 14 hourly test with XGBoost (CV(RMSE) ≤ 30% and |NMBE| ≤ 10%); the naive guess reaches ≤ 30% in {(naive <= 30).mean()*100:.0f}% of buildings.")

# ---------------------------------------------------------------- 03 model vs naive scatter
fig, ax = plt.subplots(figsize=(8.5, 8))
for u in sorted(set(uses)): m_ = uses == u; ax.scatter(naive[m_], x[m_], s=55, alpha=0.85, color=USE_COL.get(u, GREY), label=f"{u} ({m_.sum()})", edgecolor="white")
ax.plot([0, CAP], [0, CAP], "k--", lw=2, label="same error as naive"); ax.set_xlim(0, CAP); ax.set_ylim(0, CAP); ax.set_xlabel("Naive last-hour guess — CV(RMSE) %"); ax.set_ylabel("XGBoost — CV(RMSE) %"); ax.legend(loc="upper left", fontsize=9)
ax.set_title("Every building: model vs naive guess (below the line = model better)"); ax.title.set_fontsize(12)
F.save(fig, "03_Model_vs_Naive_per_Building.png", f"Each dot is one building. The XGBoost model beats the naive last-hour guess in {(x < naive).sum()} of {n} buildings and is worse in {(x >= naive).sum()}; {int((x > CAP).sum() + (naive > CAP).sum())} points lie outside the {CAP}% axis limit.")

# ---------------------------------------------------------------- 04 by building type
order = sorted(set(uses)); fig, ax = plt.subplots(figsize=(9.5, 5.5)); bp = ax.boxplot([np.minimum(x[uses == u], CAP + 1) for u in order], patch_artist=True, widths=0.5, medianprops=dict(color=NAVY, lw=2.5))
for p_, u in zip(bp["boxes"], order): p_.set_facecolor(USE_COL.get(u, GREY)); p_.set_alpha(0.85)
ax.set_xticklabels([f"{u}\n(n={int((uses == u).sum())})" for u in order]); ax.axhline(30, color=RED, ls="--"); ax.set_ylim(0, CAP + 3); ax.set_ylabel("Hourly CV(RMSE) (%)"); ax.set_title("Error by type of building (XGBoost)")
for i, u in enumerate(order, 1): ax.text(i, np.median(x[uses == u]) + 1.3, f"{np.median(x[uses == u]):.1f}%", ha="center", fontweight="bold")
F.save(fig, "04_Error_by_Building_Type.png", "Hourly CV(RMSE) by building type: " + "; ".join(f"{u} median {np.median(x[uses == u]):.1f}% (n={int((uses == u).sum())})" for u in order) + ". Retail is not represented (only 4 retail buildings passed the data-quality screen and none was drawn).")

# ---------------------------------------------------------------- 05 which model wins + pass rate
fig, axes = plt.subplots(1, 2, figsize=(12, 5)); wins = pd.Series(best).value_counts().reindex(["CatBoost", "LightGBM", "XGBoost"]).fillna(0)
bars = axes[0].bar(wins.index, wins.values, color=[MODEL_COL[k] for k in wins.index]); axes[0].set_title("Best model per building (lowest RMSE)"); axes[0].set_ylabel("Buildings"); axes[0].set_ylim(0, wins.max() * 1.18); bar_labels(axes[0], bars, "{:.0f}")
pr = [ok[m].mean() * 100 for m in MODELS]; bars = axes[1].bar(MODELS, pr, color=[MODEL_COL[m] for m in MODELS]); axes[1].set_ylim(0, 112); axes[1].set_title("Buildings passing the ASHRAE hourly test (%)"); bar_labels(axes[1], bars, "{:.0f}%")
F.save(fig, "05_Best_Model_and_Pass_Rate.png", f"Left: the model with the lowest RMSE in each building — CatBoost {int(wins['CatBoost'])}, LightGBM {int(wins['LightGBM'])}, XGBoost {int(wins['XGBoost'])} of {n}; no single model wins everywhere, so models should be benchmarked per building. Right: share of buildings passing ASHRAE Guideline 14's hourly criteria — " + ", ".join(f"{m} {p:.0f}%" for m, p in zip(MODELS, pr)) + ".")

# ---------------------------------------------------------------- 06 where the model helps most
q = np.quantile(naive, [0, .25, .5, .75, 1]); fig, axes = plt.subplots(1, 2, figsize=(13, 5.2))
axes[0].scatter(np.minimum(naive, CAP), gain, s=40, alpha=0.75, color=PURPLE, edgecolor="white"); axes[0].axhline(0, color=NAVY, lw=1.5); axes[0].set_xlabel("Naive guess error — CV(RMSE) %"); axes[0].set_ylabel("Improvement of XGBoost over naive (%)"); axes[0].set_xlim(0, CAP); axes[0].set_ylim(-150, 100); axes[0].set_title("Gain over the naive guess, per building")
gq = [np.median(gain[(naive >= q[i]) & (naive <= q[i + 1])]) for i in range(4)]; labs = ["calmest\n25%", "2nd", "3rd", "most volatile\n25%"]; bars = axes[1].bar(labs, gq, color=[SKY, SKY, ORANGE, ORANGE]); axes[1].set_ylim(0, max(gq) * 1.25); axes[1].set_ylabel("Median improvement (%)"); axes[1].set_title("Median gain by how hard the building is"); bar_labels(axes[1], bars, "{:.0f}%")
F.save(fig, "06_Where_the_Model_Helps.png", f"The model's advantage over the naive guess grows with how volatile the building is: median improvement {gq[0]:.0f}% in the calmest quarter of buildings vs {gq[3]:.0f}% in the most volatile quarter (buildings grouped by naive-guess error). Overall the median improvement is {np.median(gain):.0f}%; the model is worse than naive in {(x >= naive).sum()} buildings.")

# ---------------------------------------------------------------- 07 weather effect
def wchg(h): 
    a = np.array([b[f"h{h}_w"]["XGBoost"]["CV_RMSE_%"] for b in B]); c = np.array([b[f"h{h}_nw"]["XGBoost"]["CV_RMSE_%"] for b in B]); return (c / a - 1) * 100
w1, w24 = wchg(1), wchg(24); fig, axes = plt.subplots(1, 2, figsize=(13, 5), sharey=True)
for ax, v, ttl in [(axes[0], w1, "1 hour ahead"), (axes[1], w24, "24 hours ahead")]:
    ax.hist(np.clip(v, -15, 25), bins=np.linspace(-15, 25, 41), color=ORANGE if "24" in ttl else SKY, edgecolor="white"); ax.axvline(0, color=NAVY, lw=2); ax.axvline(np.median(v), color=RED, ls="--", lw=2.5, label=f"median {np.median(v):+.1f}%")
    ax.set_xlabel("Error change when weather is removed (%)"); ax.set_title(f"{ttl}: weather helped in {(v > 0).mean() * 100:.0f}% of buildings\n(positive = weather helped)", fontsize=12); ax.legend()
axes[0].set_ylabel("Buildings")
F.save(fig, "07_Does_Weather_Help.png", f"Effect of removing weather (temperature, humidity) on XGBoost error, per building. One hour ahead the median change is {np.median(w1):+.1f}% (weather does not help: the last hour's load already carries it); 24 hours ahead removing weather makes the error {np.median(w24):+.1f}% worse (median) and it helped in {(w24 > 0).mean()*100:.0f}% of buildings — a real but modest benefit. Changes are clipped to −15…+25% for display.")

# ---------------------------------------------------------------- 08 GridCast promises: peak error and bill error
md_t, md_g, bl_t, bl_g = tou("MD_error_mean_%"), gen("MD_error_mean_%"), tou("bill_error_mean_%"), gen("bill_error_mean_%")
fig, axes = plt.subplots(1, 2, figsize=(13, 5)); b_ = np.linspace(0, 30, 31)
axes[0].hist(np.clip(md_t, 0, 30), bins=b_, color=ORANGE, alpha=0.85, label=f"MV ToU (median {np.nanmedian(md_t):.1f}%)", edgecolor="white"); axes[0].hist(np.clip(md_g, 0, 30), bins=b_, color=SKY, alpha=0.7, label=f"MV General (median {np.nanmedian(md_g):.1f}%)", edgecolor="white")
axes[0].set_xlabel("Monthly peak (MD) error, mean over 12 months (%)"); axes[0].set_ylabel("Buildings"); axes[0].set_title("Peak-charge accuracy"); axes[0].legend()
b2_ = np.linspace(0, 15, 31); axes[1].hist(np.clip(bl_t, 0, 15), bins=b2_, color=ORANGE, alpha=0.85, label=f"MV ToU (median {np.nanmedian(bl_t):.1f}%)", edgecolor="white"); axes[1].hist(np.clip(bl_g, 0, 15), bins=b2_, color=SKY, alpha=0.7, label=f"MV General (median {np.nanmedian(bl_g):.1f}%)", edgecolor="white")
axes[1].set_xlabel("Monthly bill error, mean over 12 months (%)"); axes[1].set_title("Bill accuracy"); axes[1].legend()
F.save(fig, "08_Peak_and_Bill_Accuracy.png", f"Accuracy of GridCast's financial quantities per building over the 12 test months. Monthly peak (maximum-demand) error: median {np.nanmedian(md_t):.1f}% under ToU (worst 10% of buildings {np.nanpercentile(md_t, 90):.1f}%) and {np.nanmedian(md_g):.1f}% under MV General. Monthly bill error: median {np.nanmedian(bl_t):.1f}% (ToU) and {np.nanmedian(bl_g):.1f}% (General). Values above the axis are clipped.")

# ---------------------------------------------------------------- 09 peak-hour F1 and interval coverage
f1v, cov = sysf("peak_hour_F1"), sysf("interval_coverage_%"); fig, axes = plt.subplots(1, 2, figsize=(13, 5))
axes[0].hist(f1v, bins=np.linspace(0, 1, 21), color=PURPLE, edgecolor="white"); axes[0].axvline(np.median(f1v), color=RED, ls="--", lw=2.5, label=f"median {np.median(f1v):.2f}"); axes[0].set_xlabel("Peak-hour F1 (busiest 10% of training-year hours)"); axes[0].set_ylabel("Buildings"); axes[0].set_title("Finding the peak hours"); axes[0].legend()
axes[1].hist(np.clip(cov, 50, 100), bins=np.linspace(50, 100, 26), color=GREEN, edgecolor="white"); axes[1].axvline(90, color=NAVY, lw=2.5, label="target 90%"); axes[1].axvline(np.median(cov), color=RED, ls="--", lw=2.5, label=f"median {np.median(cov):.1f}%"); axes[1].set_xlabel("Share of real hours inside the 90% expected range (%)"); axes[1].set_title("Calibration of the expected range"); axes[1].legend(loc="upper left")
F.save(fig, "09_Peak_Hours_and_Range_Coverage.png", f"Left: peak-hour detection F1 per building (median {np.median(f1v):.2f}). Right: how often real demand fell inside GridCast's 90% expected range — median {np.median(cov):.1f}% (middle 80% of buildings: {np.percentile(cov, 10):.1f}–{np.percentile(cov, 90):.1f}%), i.e. close to the 90% target; {int((cov < 75).sum())} buildings fall below 75% (values under 50% are drawn at the left edge). {int((f1v == 0).sum())} buildings have a peak-hour F1 of 0 (no peak hour was detected), so the median hides a failing tail.")

# ---------------------------------------------------------------- 10 alerts
rec, prc = tou("peak_recall_%"), tou("alert_precision_%"); fig, axes = plt.subplots(1, 2, figsize=(13, 5))
for ax, v, ttl, col in [(axes[0], rec, "Real new monthly peaks that were flagged (recall)", NAVY), (axes[1], prc, "Alerts that were real (precision)", ORANGE)]:
    vv = v[~np.isnan(v)]; ax.hist(vv, bins=np.linspace(0, 100, 21), color=col, edgecolor="white"); ax.axvline(np.median(vv), color=RED, ls="--", lw=2.5, label=f"median {np.median(vv):.0f}%"); ax.set_xlabel("%"); ax.set_ylabel("Buildings"); ax.set_title(ttl, fontsize=12); ax.legend()
F.save(fig, "10_Peak_Alerts.png", f"Peak alerts (forecast within 3% of the running monthly peak, ToU window) per building. Median recall {np.nanmedian(rec):.0f}% — most real new monthly highs are flagged — but median precision is only {np.nanmedian(prc):.0f}%: many alerts do not become real peaks. Alerts are the weakest part of the system and are best treated as a warning to watch, not a certainty.")

# ---------------------------------------------------------------- 11 demand-response savings
sv_r, sv_p, sv_pct = tou("dr_saving_realistic_RM"), tou("dr_saving_perfect_RM"), tou("dr_realistic_%_of_bill"); ratio = sv_r / np.maximum(sv_p, 1)
fig, axes = plt.subplots(1, 2, figsize=(13, 5)); axes[0].hist(np.clip(sv_pct, 0, 12), bins=np.linspace(0, 12, 25), color=GREEN, edgecolor="white"); axes[0].axvline(np.nanmedian(sv_pct), color=RED, ls="--", lw=2.5, label=f"median {np.nanmedian(sv_pct):.1f}%"); axes[0].set_xlabel("Simulated saving, % of the annual bill (ToU)"); axes[0].set_ylabel("Buildings"); axes[0].set_title("Simulated demand-response saving"); axes[0].legend()
axes[1].hist(np.clip(ratio, 0, 1.5), bins=np.linspace(0, 1.5, 31), color=SKY, edgecolor="white"); axes[1].axvline(1, color=NAVY, lw=2); axes[1].axvline(np.nanmedian(ratio), color=RED, ls="--", lw=2.5, label=f"median {np.nanmedian(ratio):.2f}"); axes[1].set_xlabel("Realistic saving ÷ perfect-forecast saving"); axes[1].set_title("How much of the ceiling a forecast-based plan keeps"); axes[1].legend()
F.save(fig, "11_Demand_Response_Savings.png", f"Simulated saving from shifting 10% of each building's peak load for 4 hours a day (ToU tariff): median {np.nanmedian(sv_pct):.1f}% of the bill. A plan made from the forecast keeps a median {np.nanmedian(ratio)*100:.0f}% of what a perfect forecast would save. These are simulations, not measured savings — proving them needs a pilot on a real building.")

# ---------------------------------------------------------------- 12 error vs building size
sqm = np.array([b["sqm"] if b["sqm"] is not None else np.nan for b in B], float); okm = ~np.isnan(sqm)
if okm.sum() > 10:
    from scipy.stats import spearmanr
    rho, pv = spearmanr(sqm[okm], x[okm]); fig, ax = plt.subplots(figsize=(9, 5.5)); ax.scatter(sqm[okm], np.minimum(x[okm], CAP), s=45, alpha=0.75, color=PURPLE, edgecolor="white"); ax.set_xscale("log"); ax.set_xlabel("Floor area (m², log scale)"); ax.set_ylabel("Hourly CV(RMSE) (%)"); ax.set_ylim(0, CAP); ax.axhline(30, color=RED, ls="--")
    ax.set_title("Does building size matter?"); F.save(fig, "12_Error_vs_Building_Size.png", f"Hourly CV(RMSE) against floor area for {int(okm.sum())} buildings (Spearman ρ = {rho:+.2f}, p = {pv:.2f}) — {'no clear' if pv > 0.05 else 'a'} relationship between building size and forecast error.")

# ---------------------------------------------------------------- tables for the appendix
rows = pd.DataFrame({"building": [b["building"] for b in B], "use": uses, "site": [b["site"] for b in B], "sqm": sqm, "best_model": best, **{f"CV_RMSE_{m}_%": cv[m] for m in MODELS}, "CV_RMSE_naive_%": naive, **{f"NMBE_{m}_%": nm[m] for m in MODELS},
                     "ASHRAE_pass_XGBoost": ok["XGBoost"], "gain_over_naive_%": gain, "MD_error_ToU_%": md_t, "bill_error_ToU_%": bl_t, "peak_hour_F1": f1v, "interval_coverage_%": cov, "alert_recall_ToU_%": rec, "alert_precision_ToU_%": prc, "DR_saving_%_of_bill_ToU": sv_pct}).round(3)
out = Path(__file__).resolve().parent / "figures"; rows.to_csv(out / "bdg2_building_metrics.csv", index=False)
summ = pd.DataFrame({m: {"median_CV_RMSE_%": np.median(cv[m]), "p25": np.percentile(cv[m], 25), "p75": np.percentile(cv[m], 75), "ASHRAE_pass_%": ok[m].mean() * 100, "median_NMBE_%": np.median(nm[m]), "best_in_buildings": int((best == m).sum())} for m in MODELS}).T.round(2); summ.loc["Naive last hour"] = [np.median(naive), np.percentile(naive, 25), np.percentile(naive, 75), np.nan, np.nan, np.nan]; summ.to_csv(out / "bdg2_model_summary.csv")
rows[~ok["XGBoost"]].sort_values("CV_RMSE_XGBoost_%", ascending=False).to_csv(out / "bdg2_failures.csv", index=False); F.finish()
