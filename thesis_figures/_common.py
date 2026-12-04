"""Shared helpers for the thesis-figure scripts (consistent style, safe paths, automatic captions)."""
from __future__ import annotations
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")                       # no window needed: just write PNG files
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import seaborn as sns

ROOT = Path(__file__).resolve().parents[1]          # the gridcast/ project folder, wherever it is stored
ORANGE, NAVY, BLUE, PURPLE, SKY, GREEN, RED, GREY = "#F36F21", "#1B2A41", "#4C8DF6", "#6B4EE6", "#7CC7EE", "#1FA38A", "#E0386B", "#9AA7BA"
MODEL_COL = {"XGBoost": ORANGE, "CatBoost": SKY, "LightGBM": PURPLE, "Blend": GREEN,
             "Naive (lag-1)": GREY, "Seasonal naive (lag-24)": "#B9C3D3", "Seasonal naive (lag-168)": "#D3DAE5"}
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
FEATURE_NAMES = {"lag_1": "Demand 1 h ago", "lag_2": "Demand 2 h ago", "lag_3": "Demand 3 h ago", "lag_24": "Same hour yesterday", "lag_48": "Same hour 2 days ago",
                 "lag_168": "Same hour last week", "roll_mean_24": "Mean of last 24 h", "roll_std_24": "Std of last 24 h", "roll_mean_168": "Mean of last week",
                 "hour": "Hour of day", "dayofweek": "Day of week", "month": "Month", "is_friday": "Is Friday", "is_weekend": "Is weekend", "hour_sin": "Hour (sin)",
                 "hour_cos": "Hour (cos)", "doy_sin": "Season (sin)", "doy_cos": "Season (cos)", "Temp": "Temperature", "Hum": "Humidity", "MAX Tem": "Daily max temp",
                 "Min Tem": "Daily min temp", "temp_range": "Daily temp range", "cooling_deg": "Cooling degrees"}


def setup_style():
    sns.set_theme(style="whitegrid")
    plt.rcParams.update({"font.size": 12, "axes.titlesize": 14, "axes.titleweight": "bold", "axes.labelsize": 12, "legend.frameon": True})


def bar_labels(ax, bars, fmt="{:.1f}", pad=0.012, fontsize=11):
    lo, hi = ax.get_ylim(); rng = hi - lo
    for b in bars:
        h = b.get_height()
        ax.text(b.get_x() + b.get_width() / 2, h + pad * rng, fmt.format(h), ha="center", va="bottom", fontsize=fontsize, fontweight="bold")


class Figures:
    """Saves figures at 300 dpi and writes captions.md with a thesis-ready caption (including the numbers) for each one."""

    def __init__(self, outdir: Path, heading: str):
        self.out = Path(outdir); self.out.mkdir(parents=True, exist_ok=True); self.heading = heading; self.items = []

    def save(self, fig, filename: str, caption: str):
        fig.tight_layout(); fig.savefig(self.out / filename, dpi=300, bbox_inches="tight", facecolor="white"); plt.close(fig)
        self.items.append((filename, caption)); print("Saved:", filename)

    def finish(self):
        lines = [f"# {self.heading}", "", "Figure captions with the numbers used in each figure (copy into the thesis; edit the wording as needed).", ""]
        for f, c in self.items:
            lines += [f"## {f}", "", c, ""]
        (self.out / "captions.md").write_text("\n".join(lines), encoding="utf-8")
        print(f"\nALL DONE! {len(self.items)} figures + captions.md written to {self.out}")


def load_gridcast_json():
    return json.load(open(ROOT / "public" / "data" / "gridcast_data.json"))
