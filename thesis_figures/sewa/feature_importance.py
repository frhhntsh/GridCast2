"""SEWA – figure 8: feature importance of the ACTUAL trained XGBoost model.      Run:  python thesis_figures/sewa/feature_importance.py

Why this replaces the original feature_importance.py
  The original retrained a different, simplified model (6 features, 100 trees, fitted on the 2021 TEST year) and described it as the
  pipeline's model. The real model (pipeline/gridcast_pipeline.py) uses 23 features, 600 trees and is trained on 2020 only, so its
  importances differ (e.g. demand 1 h ago: 70.9%, not 88.4%). A thesis figure must describe the model that was actually evaluated,
  so this version reads the importances the pipeline exported from that model (public/data/gridcast_data.json → benchmark.importance_xgb).
  Importance = XGBoost's default 'gain' share, normalised to 100%. Only the top 15 features are exported by the pipeline.
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from _common import *

setup_style()
data = load_gridcast_json(); imp = data["benchmark"]["importance_xgb"]
items = sorted(imp.items(), key=lambda kv: kv[1])[-12:]                       # top 12, smallest at the bottom
labels = [FEATURE_NAMES.get(k, k) for k, _ in items]; vals = [v * 100 for _, v in items]
fig, ax = plt.subplots(figsize=(10, 6.5))
bars = ax.barh(range(len(vals)), vals, color=[ORANGE if i == len(vals) - 1 else "#9DB4D3" for i in range(len(vals))])
ax.set_yticks(range(len(vals))); ax.set_yticklabels(labels, fontsize=12); ax.set_xlabel("Importance (share of total gain, %)"); ax.set_xlim(0, max(vals) * 1.15)
ax.set_title("Feature importance of the trained XGBoost model (SEWA, 23 features)", fontweight="bold")
for b, v in zip(bars, vals): ax.text(v + max(vals) * 0.01, b.get_y() + b.get_height() / 2, f"{v:.1f}%", va="center", fontweight="bold")
top = sorted(imp.items(), key=lambda kv: -kv[1])[:3]; weather = sum(v for k, v in imp.items() if k in ("Temp", "Hum", "MAX Tem", "Min Tem", "temp_range", "cooling_deg")) * 100
f = Figures(Path(__file__).resolve().parent / "figures", "SEWA – feature importance")
f.save(fig, "8_Feature_Importance.png", f"Feature importance (XGBoost gain share) of the model trained on 2020 and evaluated on 2021. The three most important features are {FEATURE_NAMES.get(top[0][0], top[0][0])} ({top[0][1]*100:.1f}%), {FEATURE_NAMES.get(top[1][0], top[1][0])} ({top[1][1]*100:.1f}%) and {FEATURE_NAMES.get(top[2][0], top[2][0])} ({top[2][1]*100:.1f}%): hour-ahead forecasting leans almost entirely on recent demand. Weather features together account for {weather:.1f}% (among the top 15).")
# keep captions.md complete: append this figure to the main captions file if it exists
cap = Path(__file__).resolve().parent / "figures" / "captions.md"
if cap.exists() and "8_Feature_Importance.png" not in cap.read_text(encoding="utf-8"):
    cap.write_text(cap.read_text(encoding="utf-8").rstrip() + f"\n\n## 8_Feature_Importance.png\n\n{f.items[0][1]}\n", encoding="utf-8")
else:
    f.finish()
