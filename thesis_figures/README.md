# Thesis figures

Everything you need to produce figures and tables as evidence in the thesis. Run from anywhere:

```bash
pip install -r thesis_figures/requirements.txt
python thesis_figures/make_all_figures.py          # regenerates all three sets (~1 minute)
```
or one set at a time:

| Set | Command | What it shows |
|---|---|---|
| SEWA demo (train 2020 → test 2021) | `python thesis_figures/sewa/visualization.py` and `.../feature_importance.py` | 10 figures: metrics, baselines, peak detection, errors, heatmap, week plot, feature importance |
| CU-BEMS, Bangkok office (real building) | `python thesis_figures/cubems/make_cubems_figures.py` | 17 figures: load profile & rebound, accuracy vs ASHRAE limits, week plot, errors by hour/month, peaks, bills, alerts, savings, history needed, SEWA-model transfer test, load shares |
| BDG2, 100 real commercial buildings | `python thesis_figures/bdg2/make_bdg2_figures.py` | 12 figures + 3 CSV tables: error distributions, model vs naive, by building type, best model, weather effect, peak/bill accuracy, alerts, savings |

Every folder gets `figures/*.png` (300 dpi), `figures/captions.md` (a caption with the numbers for each figure, ready to paste and edit) and, for CU-BEMS/BDG2, CSV tables for the appendix.

Notes
* `sewa/original_as_uploaded/` keeps the first versions of the SEWA scripts and images untouched. They were replaced because (1) the peak threshold used the TEST year instead of the training year, so F1 differed from the app (0.931 vs 0.946), and (2) the feature-importance script retrained a simplified model on the test year instead of reading the real trained model's importances. Use the new versions in the thesis.
* Captions are generated from the numbers; check the wording before pasting, and keep the limits stated in the main README (BDG2 is not tropical; savings are simulated; CU-BEMS is one building).
* Re-run `validation/validate_cubems.py` / `validate_bdg2.py` first if you change anything about the models; the figure scripts read their results.
