# GridCast.my

AI load forecasting & demand-response decision support for Malaysian commercial buildings.
FYP — Universiti Putra Malaysia. A **static web app** (no server needed) + a Python training pipeline.

```
gridcast/
├─ public/                 ← the website (this folder is what you deploy)
│  ├─ index.html, css/, js/, assets/, vendor/
│  └─ data/gridcast_data.json   ← forecasts + benchmark exported by the pipeline (~420 KB)
├─ pipeline/               ← Python: cleans data, trains XGBoost/CatBoost/LightGBM, exports the JSON
├─ tests/                  ← proves the JS bill/demand-response engine == the Python reference
├─ legacy_streamlit/       ← the earlier Streamlit prototype (kept for reference)
└─ vercel.json
```

## Run it locally
```bash
cd public
python -m http.server 8000      # then open http://localhost:8000
```
(Open it through a server — double-clicking index.html won't work because the app loads a JSON file.)

## Deploy on Vercel (free, no build step)
**Option A – CLI (fastest)**
```bash
npm i -g vercel
cd gridcast
vercel            # first run: answer the prompts (framework: Other). 
vercel --prod     # publishes https://<project>.vercel.app
```
`vercel.json` already tells Vercel to serve the `public` folder.

**Option B – GitHub**: push this folder to a GitHub repo → vercel.com → *Add New Project* → import it →
Framework Preset **Other**, Output Directory **public**, no build command → Deploy.

**Custom domain (gridcast.my)**: Vercel → Project → Settings → Domains → add `gridcast.my`, then add the DNS
records Vercel shows you at the registrar where the .my domain is bought. Netlify, Cloudflare Pages and GitHub
Pages also work — it is just static files.

## Re-train / refresh the data
```bash
cd pipeline
pip install -r requirements.txt
python gridcast_pipeline.py --excel "SEWA Electricity Demand Forecasting (Checked) - 2020&2021.xlsx"
python gridcast_pipeline.py --excel "..." --trials 25     # Bayesian (Optuna) tuning – Stage 6 of the proposal
```
This rewrites `public/data/gridcast_data.json`. Commit it and redeploy.

## Validation on real commercial buildings (`validation/`)
Your supervisor asked for validation on real commercial-building data. Two datasets were supplied:

| | CU-BEMS (Bangkok office) | BDG2 (1,636 buildings) |
|---|---|---|
| Status | **Done** — shown in the app (Behind the scenes) | **Done** — 100 real commercial buildings, shown in the app |
| Why useful | Tropical climate, real building, AC / lighting / plug split | Breadth: many buildings and uses |
| Limits | One building, ~3.7 test months, no outdoor weather, `2019Floor6.csv` truncated | N. America / Europe; Retail under-represented (4 passed screening); poor-quality meters screened out |

```bash
cd validation
python prepare_cubems.py --src <folder with the 14 CU-BEMS csv files>     # 733 MB of 1-minute data -> data/cubems_hourly.csv
python validate_cubems.py --sewa "<SEWA workbook>"                        # -> results/cubems_results.json
# BDG2: first get the REAL files (git lfs install && git clone https://github.com/buds-lab/building-data-genome-project-2.git)
python validate_bdg2.py --root <path to that clone> --max-buildings 100   # ~10 s per building
python export_for_web.py                                                  # -> public/data/validation.json (shown in the app)
```
Headline results (hour-ahead, trained per building on the first year, tested on unseen data):
* **BDG2, 100 buildings (train 2016 → test 2017):** median CV(RMSE) 8.4% (naive last-hour guess 10.2%); **94 of 100 pass** ASHRAE Guideline 14's hourly limits (30% / ±10%);
  the model beats the naive guess in 78 of 100 (worse in 22); typical monthly peak (MD) error 3.8% (worst 10%: 13%); 90% range held 89.8% of the time.
  Weather: no help at 1 h ahead, ~2.4% at 24 h ahead. CatBoost was the best model in 71 buildings, LightGBM 26, XGBoost 3.
* **CU-BEMS, Bangkok office:** CV(RMSE) ≈ 10% and NMBE ≈ −0.1% vs 49% for the naive guess; MD error 1.2% under ToU.
* A model trained on SEWA and applied as-is to the Bangkok building scores ≈ 50% (fails) — so GridCast must be trained **per building**; SEWA is the prototype.
* Weak spots: peak **alerts** (typical precision ~32%), irregular buildings (4 of the 6 failures have a naive error above 30% too), and level shifts between years.

## Thesis figures (`thesis_figures/`)
`python thesis_figures/make_all_figures.py` regenerates ~40 figures (300 dpi), captions with the numbers, and appendix tables for the SEWA demo,
the Bangkok office (CU-BEMS) and the 100 real buildings (BDG2). Details in `thesis_figures/README.md`. The first versions of the SEWA scripts and
images are kept in `thesis_figures/sewa/original_as_uploaded/`.

## Tests
```bash
cd tests
node engine_check.mjs && python engine_check.py      # JS bill/demand-response engine == Python reference (≈1e-9)
node scenario_check.mjs                              # what-if levers, rebound, realistic-vs-perfect-forecast savings
python serve_like_vercel.py 8702 &                   # serves public/ with the headers (incl. CSP) from vercel.json
python browser_smoke.py http://localhost:8702        # 28 browser checks (needs: pip install playwright && playwright install chromium)
```

## Check the maths
```bash
cd tests && node engine_check.mjs && python engine_check.py && node scenario_check.mjs     # expects WORST DIFFERENCE ≈ 1e-9
```

## How the demo works (for the pitch)
* The **demo clock** can be set to *any* date. The research dataset covers one year (2021), so your date is
  matched to the same weekday in 2021 and the page says so. With a real smart meter connected, the clock is just "now".
* **▶ Run the live demo** advances one hour per ~1.5 s and **pauses automatically** when GridCast raises a peak alert.
* **Building settings** (top-right chip) change name, size, tariff, flexible load and model — everything recalculates.
* Settings are stored in the browser (localStorage). Nothing leaves the user's device.

## Honest-by-design choices
* Every page carries a **“Simulated 2021 replay”** badge; the month picker never shows months after the demo clock.
* **Realistic vs ceiling savings:** moves are planned from the *forecast* and applied to the *real meter* (realistic); the ceiling assumes a perfect forecast.
* The **expected range** is an empirical 5–95% band; its measured coverage on the 2021 test year is shown in the app.
* **Weather:** hour-ahead accuracy does not depend on weather; day-ahead accuracy does (~12% worse without it). See “Behind the scenes”.
* JSON has `schema_version`; the app refuses a mismatched file with a clear message. Saved settings are validated on load.

## What-if studio
The **What-if** tab answers "what happens if we change how the building runs?" with five combinable levers —
**aircond, lighting, EV chargers, water pumps/storage, non-essential equipment** — each with its own hours, depth, share of load and comeback.
It shows the change in **bill, peak charge, energy and room temperature**, warns about the **rebound ("snap-back") peak**,
lets you **pin scenarios to compare**, and has a **"Find the best plan"** search that keeps the room under your comfort limit.
Assumptions (editable): aircond = 50% of load, 30% of the saved energy comes back after, one-room warm-up model with a
building time-constant, typical Malaysian outdoor weather (25–33 °C). The dataset has no aircond sub-meter, so treat comfort
numbers as indicative and calibrate with your own chiller data.

## Tariff (TNB RP4, effective 1 Jul 2025)
| | MV General (ex-C1) | MV ToU (ex-C2) |
|---|---|---|
| Energy | 29.83 sen/kWh | peak 31.32 / off-peak 27.23 sen/kWh |
| Capacity + Network | RM 29.43 + 59.84 = **RM 89.27**/kW | RM 30.19 + 66.87 = **RM 97.06**/kW |
| Retail | RM 200/month | RM 200/month |
| Peak window | – | 2 pm–10 pm Mon–Fri (peak-period MD only) |
Plus monthly **AFA** (sen/kWh, editable). Legacy C1/C2 presets are included for comparison. Verify against your own bill.

## Honest limits
* Demo building = SEWA (Sharjah) utility load, rescaled. A real building needs its own meter history and a re-train.
* Hourly data: TNB bills on the highest **half-hour**, so real peaks are slightly higher. Public holidays are not off-peak yet.
* Advice only — GridCast never switches equipment.
