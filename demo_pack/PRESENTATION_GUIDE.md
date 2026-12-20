# GridCast — presentation guide

Everything here was tested in the real app. The numbers marked **(verified)** are what the app showed when I ran this pack with data ending 7 Dec 2026;
if you regenerate the data or retrain, small numbers will move by a few percent — the messages and behaviour stay the same.

## 0. Say this first (honesty line)
> "Menara Contoh is **synthetic data I generated** to look like a Malaysian office tower — I do not yet have real Malaysian building data. It lets me show the
> upload-and-forecast workflow. The accuracy evidence comes from **real buildings**: 100 BDG2 buildings and a real Bangkok office."

The accuracy GridCast shows on Menara Contoh is *not* evidence of real-world accuracy, because I simulated that building myself.

## 1. What is in the pack (`demo_pack/files/`)
| File | Purpose | What the app does (verified) |
|---|---|---|
| `VALID_1_menara_contoh_hourly_kw.csv` | Normal hourly export (kW), 365 days to 7 Dec 2026 | Accepts; "Good amount of history"; cleans 3 zero readings, 1 spike, 9 short gaps |
| `VALID_2_menara_contoh_30min_kwh_end_stamped.csv` | Smart-meter style: 30-min **kWh**, DD/MM/YYYY, timestamps at the **end** of each interval | Same result; shows the unit/stamp settings and finds the 30-minute peak uplift (**1.9%**) |
| `MESSY_but_usable_export_semicolon_unsorted.csv` | Title lines on top, semicolons, decimal commas, shuffled days, duplicate rows, "N/A", a footer | Still accepted (150 days) — shows robustness |
| `WARNING_stale_export_ends_two_years_ago.csv` | Valid data that ends in Dec 2024 | Accepted, but warns: "The last reading is 728 days old… upload a fresh export" |
| `INVALID_1_too_few_rows.csv` | 30 rows | "That file has fewer than 50 rows. Please upload the full meter export (at least 5 weeks of hourly or finer readings)." |
| `INVALID_2_not_enough_history_3_weeks.csv` | 21 days | Reads fine, then **"Not enough data yet"**: "GridCast needs at least 35 days (5 weeks) of usable data… (you have 21)" |
| `INVALID_3_daily_readings_only.csv` | One reading per day | "The readings are daily. GridCast needs hourly data or finer (30-min or 15-min exports from your TNB smart meter work well)." |
| `INVALID_4_no_date_column.csv` | Meter ID / Reading / Floor, no dates | "I could not find a timestamp column. The first column should contain dates and times…" |
| `INVALID_5_no_numbers.csv` | Dates + a text "Status" column | "I could not find a column of numbers for the load. Make sure the export has a kW or kWh column." |
| `INVALID_6_frozen_meter.csv` | Meter stuck at 412.5 kW for 120 days | "After removing impossible readings almost nothing was left (… 2880 hours of a frozen meter value…). This usually means a faulty meter or the wrong load column" |
| `INVALID_7_excel_file.xlsx` | A real Excel workbook | "Excel files are not read directly yet — in Excel choose File → Save As → CSV (Comma delimited) and upload that." |

## 2. Building settings to type in (Menara Contoh)
| Field (Setup page) | Enter |
|---|---|
| Building name | Menara Contoh |
| Your first name | anything |
| Building type | Office tower |
| Floor area (m²) | 24,000 |
| Rest days | Saturday + Sunday — GridCast **suggests exactly this** from the data ("From your data, GridCast suggests: Sat, Sun") |
| Public holidays | Click **"Treat them as holidays"** — GridCast finds all 14 closures in the data by itself (25 Dec 2025, 1 Jan, 2 Feb, 17–18 Feb, 23 Mar, 1 May, 27 May, 1 Jun, 17 Jun, 25 Aug, 31 Aug, 16 Sep, 9 Nov) |
| Tariff | Medium Voltage ToU (RP4) — default |
| AFA (sen/kWh) / other charges | 3.61 (default) / 0 |
| Peak uplift for 30-min peaks | auto-filled with the 30-minute file (1.9%); leave 0 with the hourly file |
| Load you could shift or switch off | 130 kW (filled in automatically = 10% of the highest demand) |
| What-if shares (measured in the simulation, weekdays 2–10 PM) | Aircond 40% · Lighting 13% · Equipment 15% · switch EV and pumps off |

Holiday dates come from the official 2026 federal calendar and published lists. Hari Raya and replacement days depend on government declaration — double-check before quoting them.
Full sheet (auto-generated for your exact data): `files/building_settings.md`.

## 3. Run of show (~15 minutes)
**A. Built-in demo (3 min).** Setup → *Use this demo* (SEWA) → *Train and start* (≈12 s, progress bar) → Now → Forecast. Tick **"show what really happened"**.
- SEWA, present = Mon 11 Oct 2021 08:00 **(verified)**: the real next week came in with error **8.4%**, forecast ran about 8% high (bias −7.8%). Say it: "this is a transition month, where it is weakest."
- Try the Bangkok office (real building): present = Mon 2 Sep 2019 **(verified)**: error **14.7%**, bias −3.3%.
- To show a live "chance of a new monthly peak" percentage, set the demo present to **1 PM on a weekday** (Set present & re-train): the next hour is then 2 PM, inside the peak window.
- Click **+1 day**: time passes without retraining. Click **Set present & re-train** to move the clock.

**B. Your own data (6 min).** Setup → *Erase everything* (bottom) → choose `VALID_2…30min_kwh_end_stamped.csv`.
1. Point at the detected columns; set **"Each timestamp marks the → end of the interval"**; click *Read and check the data*.
2. Show the summary: 17,510 30-minute readings → 8,760 hours, 365 days, 100% complete; **Cleaned: 3 zero readings, 1 spike, 9 short gaps**; "30-minute peaks run about 1.9% above the hourly average".
3. *Use this data* → note the rest-day suggestion and the closure list → *Treat them as holidays* → fill the settings → *Train and start* (≈8–10 s).
4. **Model ready: "beats the 'repeat the last hour' guess by 70%"** (verified). Open the dashboard:
   - Now: next hour Tue 8 Dec 12–1 AM **297 kW** (280–316), quiet hour. The "Chance of a new monthly peak" card says **Not applicable** because 12–1 AM is outside the 2 PM–10 PM weekday peak-charge period — say that out loud; the percentages are on the Forecast page; this month so far **RM 129,854**, projected **RM 224,298**; highest demand so far **1,041 kW**, peak charge **RM 102,930 (46% of the bill)** (all verified).
   - Forecast: Tue 920 kW → Mon 955 kW; Sat/Sun marked rest days (410 / 340 kW); each day is tagged Reliable / Good / Typical-pattern outlook.

**C. Planned closure — future holidays (1.5 min).** Setup → add **10 Dec 2026** as a holiday → *Re-train* → Forecast. **Thu 10 Dec drops from 994 kW (42% chance of a new monthly peak) to a rest-day 379 kW** (verified). "Tell GridCast about shutdowns and the forecast follows."

**D. What-if and Savings (3 min).** What-if → *Setpoint +2 °C, 2–6 PM*.
- "Rest of this month" (verified): saves only **RM 952** and the peak charge is unchanged — GridCast explains that this month's highest demand (1,041 kW) has already happened.
- Switch to **"A typical full month"**: **saves RM 7,076, peak 1,025 → 964 kW**, room warms to 25.0 °C (within limit).
- Savings → *Shift to quiet hours* **RM 13,136 (6.1%)** · *Switch off for a while* **RM 16,672 (7.7%)** · *Stay under a limit* **RM 8,004 (3.7%)** over a typical January (verified). All **simulated**.

**E. Invalid files (3 min).** Setup → choose each INVALID file in turn (table above). INVALID_2, _3 and _6 only show their message after you press *Read and check the data*; the others show it as soon as you choose the file. Finish with the WARNING file ("The last reading is 728 days old").

**F. Close with limits (1 min).** Day 3–7 forecasts are an outlook, not a promise; savings are simulated; no Malaysian building data yet — the next step is 6–12 months of meter data from a real building.

## 4. Likely questions
- **"Is this real data?"** No — synthetic. The real evidence is BDG2 (100 buildings) and the Bangkok office.
- **"Why did the demo forecast run 8% high?"** Load was falling into October; the model assumes the recent pattern continues. The Forecast page states this limitation.
- **"Where does training happen?"** In your browser; the file never leaves your computer.
- **"Is it XGBoost?"** The deployed model is a gradient-boosted-tree model written for the browser; on 14 datasets its error was on average 0.97× (next hour) and 0.98× (day ahead) of XGBoost's. XGBoost, CatBoost and LightGBM were benchmarked in Python.
- **"Why does it say 'Not applicable'?"** Under the TNB Medium Voltage ToU tariff only the highest half-hour between 2 PM and 10 PM on weekdays sets the peak charge, so an overnight or weekend hour can't create a new monthly peak.
- **"Is the bill accurate?"** Mid-month projections were within about 5–6% of the real bill on average in tests on two buildings; it is an estimate from your tariff settings, not a TNB bill.

## 5. Before the day
1. Start GridCast: double-click `start_gridcast.bat` (Windows) or `start_gridcast.command` (Mac) in the project folder — or `cd public && python3 -m http.server 8000` — and open http://localhost:8000. The launchers open `http://localhost:8000/?fresh`, so GridCast always starts clean on the Setup page — exactly like a first-time user. (If you start it by hand and see an old building, open `http://localhost:8000/?fresh`, or use Setup → *Erase everything*.) Reloading the page after that keeps what you set up. Keep the terminal window open while presenting. Do a **full dry run** on the machine you will present on.
2. If you present **more than a day after 7 Dec 2026**, regenerate fresh data (otherwise the app correctly warns the data is old):
   `python demo_pack/make_demo_pack.py --end YYYY-MM-DD` (use the day before; the settings sheet then prints the right closure date).
3. Have a fallback: screenshots of every step are in `expected_screens/`.
