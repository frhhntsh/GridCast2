# GridCast.my — AI load forecasting & demand-response decision support for commercial buildings

Final Year Project, Universiti Putra Malaysia. A building manager uploads their meter data, GridCast learns the building with **XGBoost** (a small program on the same computer),
and then forecasts forward: the next hour, the next 7 days, this month's bill and peak charge, and what a change (aircond, lighting, EV, pumps…) would be worth.
It gives advice only and never switches equipment.

## How it works
1. **Setup** – upload a CSV (hourly / 30-min / 15-min, kW or kWh; or try a demo building), describe the building (type, rest days, holidays, TNB tariff, flexible load), press *Train*.
2. **Training uses XGBoost** (5–15 s). `server/gridcast_server.py` runs on the same computer (localhost only): it serves the app and trains XGBoost on the building's own feature matrix. It sends the trained trees back in the app's own tree format, so every forecast (including the chained 7-day path) is computed instantly in the browser. Data never leaves the computer. If the server is not running, or XGBoost is not installed, the app trains its **built-in backup model** (gradient-boosted trees in JavaScript, `public/js/gbdt.js`) in a Web Worker and says so on screen.
3. **Forecasting** (`forecast.js`, `live.js`): next hour from the latest reading → chained forward for 24 h → blended with the building's "typical week" for days 2–7, with weights chosen by a back-test on the building's own last weeks. Ranges and "chance of a new monthly peak" are calibrated from the same back-test. Where the model is not better than a simple baseline, the baseline is used.
4. **Bills / What-if / Savings** act on the forecast: the rest of this month (measured so far + forecast + typical week), or a typical full month.
5. **Demo mode** replays a built-in building: the model sees nothing after a "present" you choose, so the forecast can be compared with what really happened.

Pages: Setup · Now · Forecast · Usage · Bills · What-if · Savings. (The technical evidence — validation on real buildings, model comparisons — is not shown in the app; it lives in `validation/`, `thesis_figures/` and the thesis.)

## Folder map
```
server/                local Python server: serves public/ and trains XGBoost (gridcast_server.py, requirements.txt)
public/                the web app (plain files)
  index.html, css/, vendor/chart.umd.min.js, assets/fonts
  js/  app.js store.js worker.js            app shell, state, background trainer (XGBoost first, built-in backup)
       xgb_client.js                        talks to the local server; converts XGBoost trees for the browser
       gbdt.js forecast.js live.js          built-in backup model + tree evaluator, forecasting pipeline, month projection / risk
       ingest.js                            CSV reading, resampling, cleaning, data checks
       engine.js                            TNB RP4 tariffs, bills, demand response, what-if levers
       pages_*.js ui.js charts.js dom.js    pages and UI helpers (liquid-glass theme in css/styles.css, Inter font)
  data/demo_datasets.json                   two demo buildings (SEWA 2020–21, Bangkok office CU-BEMS)
  data/validation.json, gridcast_data.json  one reassurance line on Bills; benchmark data read by the thesis_figures scripts
  sample_data/                              two sample meter exports to try the upload
pipeline/              original Python research pipeline (XGBoost / CatBoost / LightGBM benchmark on SEWA)
validation/            real-building validation (CU-BEMS, 100 BDG2 buildings), JS-vs-XGBoost parity, results/*.json
thesis_figures/        scripts + figures + captions for the thesis (see its README)
demo_pack/             presentation pack: a synthetic Malaysian office building to upload, invalid files for the error demo, settings sheet, guide
tests/                 automated tests (below)
legacy_streamlit/      first Streamlit prototype          legacy_replay_ui/   previous replay-style front end
```

## Run it (localhost — no hosting needed)
- **Windows:** double-click `start_gridcast.bat`.  **Mac:** double-click `start_gridcast.command` (first time: right-click → Open).  **Linux:** `bash start_gridcast.sh`.
- The launchers open `http://localhost:8000/?fresh`, which **forgets any previously saved building** and starts on the Setup page (ideal for a presentation). To continue where you left off, open `http://localhost:8000` directly.
- The launchers install XGBoost the first time (`pip install -r server/requirements.txt`, needs internet), then start `server/gridcast_server.py`.
- Or by hand: `pip install -r server/requirements.txt && python3 server/gridcast_server.py`, then open http://localhost:8000. (`cd public && python3 -m http.server 8000` still works, but then the app uses only the built-in backup model.)
- Always use the same address (port 8000): the browser keeps your uploaded building and settings per address. Do not open `index.html` by double-clicking (it needs a web server).
Hosting without the Python server is possible (the site is plain files, Vercel/GitHub Pages, Output Directory = `public`), but it then runs on the built-in backup model only.

## Tests
```bash
node tests/ingest_check.mjs                              # CSV formats, cleaning, holiday detection
cd tests && node engine_check.mjs && python3 engine_check.py   # JS tariff engine = Python (≈1e-9)
node scenario_check.mjs                                  # what-if / savings engine
node tests/js_parity.mjs <fixtures>                      # in-browser model vs XGBoost (fixtures: validation/parity_python_reference.py)
node tests/rolling_origin.mjs <fixtures> <names…>        # real out-of-sample accuracy of the 7-day forecast
node tests/live_check.mjs                                # mid-month bill/peak projection vs the real month
python3 server/gridcast_server.py --port 8702 &  python3 tests/browser_app.py http://localhost:8702        # end-to-end in a real browser, XGBoost path
python3 tests/serve_like_vercel.py 8702 &  EXPECT_ENGINE=builtin python3 tests/browser_app.py http://localhost:8702   # same, backup-model path (no server)
node tests/xgb_end_to_end.mjs                            # app's predictions = XGBoost's own; HTTP server; fallback
python3 tests/xgb_fallback_browser.py http://localhost:8703   # server up but training fails -> backup model + message
```

## Evidence (all in `validation/results/`)
| Test | Result |
|---|---|
| In-browser model vs XGBoost (14 datasets) | error 0.97× (next hour) and 0.98× (day ahead) of XGBoost's on average; worst case 1.04× / 1.12× |
| Next-hour forecast, real buildings | CV(RMSE) well inside ASHRAE Guideline 14 hourly limits; far better than repeating the last hour |
| Beyond ~24 h, real buildings | about as good as a "typical week" (−7% … +18% vs typical week), so the app blends the two and says so |
| 90% ranges, out of sample | held 87–100% of the time (one case 79%) |
| Mid-month bill projection (from the 12th) | 6.2% mean error (SEWA, 21 cut-offs), 4.7% (Bangkok office, 10 cut-offs) |
| 100 real BDG2 buildings, Bangkok CU-BEMS | see `validation/` and `thesis_figures/` |

## Honest limits
- Day-ahead and beyond are much harder than next-hour for a single building; days 3–7 are an outlook, not a promise.
- Projections miss most when load is changing fast (spring/autumn): they assume the recent typical week continues.
- Savings are **simulated**, not measured; proving them needs a pilot on a real building. What-if load shares and the room-temperature model are assumptions.
- Validation buildings are from the US/Europe (BDG2) and one Bangkok office (CU-BEMS); there is no Malaysian building data yet (6–12 months from UPM facilities would be the next step).
- Weather is not used. Public holidays are entered by the user. Excel files must be saved as CSV first. TNB's half-hour peak is approximated with an adjustable uplift on hourly data.
- Tariff: TNB RP4 (from 1 July 2025); check the AFA and other charges against your bill.
