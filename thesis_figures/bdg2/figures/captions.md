# BDG2 – validation across 100 real commercial buildings

Figure captions with the numbers used in each figure (copy into the thesis; edit the wording as needed).

## 01_Error_Distribution_by_Model.png

Distribution of hourly CV(RMSE) over 100 buildings (each trained on 2016, tested on 2017). Median: XGBoost 8.4%, LightGBM 7.5%, CatBoost 7.6%, naive last-hour guess 10.2%. Values above 40% are drawn at the top of the axis.

## 02_Cumulative_Error_Distribution.png

Cumulative share of buildings by hourly CV(RMSE). 94% of buildings pass the ASHRAE Guideline 14 hourly test with XGBoost (CV(RMSE) ≤ 30% and |NMBE| ≤ 10%); the naive guess reaches ≤ 30% in 92% of buildings.

## 03_Model_vs_Naive_per_Building.png

Each dot is one building. The XGBoost model beats the naive last-hour guess in 78 of 100 buildings and is worse in 22; 6 points lie outside the 40% axis limit.

## 04_Error_by_Building_Type.png

Hourly CV(RMSE) by building type: Entertainment/public assembly median 10.9% (n=31); Lodging/residential median 7.1% (n=21); Office median 7.0% (n=48). Retail is not represented (only 4 retail buildings passed the data-quality screen and none was drawn).

## 05_Best_Model_and_Pass_Rate.png

Left: the model with the lowest RMSE in each building — CatBoost 71, LightGBM 26, XGBoost 3 of 100; no single model wins everywhere, so models should be benchmarked per building. Right: share of buildings passing ASHRAE Guideline 14's hourly criteria — XGBoost 94%, LightGBM 95%, CatBoost 95%, Blend 95%.

## 06_Where_the_Model_Helps.png

The model's advantage over the naive guess grows with how volatile the building is: median improvement 16% in the calmest quarter of buildings vs 29% in the most volatile quarter (buildings grouped by naive-guess error). Overall the median improvement is 20%; the model is worse than naive in 22 buildings.

## 07_Does_Weather_Help.png

Effect of removing weather (temperature, humidity) on XGBoost error, per building. One hour ahead the median change is -0.1% (weather does not help: the last hour's load already carries it); 24 hours ahead removing weather makes the error +2.4% worse (median) and it helped in 74% of buildings — a real but modest benefit. Changes are clipped to −15…+25% for display.

## 08_Peak_and_Bill_Accuracy.png

Accuracy of GridCast's financial quantities per building over the 12 test months. Monthly peak (maximum-demand) error: median 3.8% under ToU (worst 10% of buildings 13.0%) and 4.6% under MV General. Monthly bill error: median 1.9% (ToU) and 2.1% (General). Values above the axis are clipped.

## 09_Peak_Hours_and_Range_Coverage.png

Left: peak-hour detection F1 per building (median 0.82). Right: how often real demand fell inside GridCast's 90% expected range — median 89.8% (middle 80% of buildings: 82.9–94.3%), i.e. close to the 90% target; 3 buildings fall below 75% (values under 50% are drawn at the left edge). 6 buildings have a peak-hour F1 of 0 (no peak hour was detected), so the median hides a failing tail.

## 10_Peak_Alerts.png

Peak alerts (forecast within 3% of the running monthly peak, ToU window) per building. Median recall 68% — most real new monthly highs are flagged — but median precision is only 32%: many alerts do not become real peaks. Alerts are the weakest part of the system and are best treated as a warning to watch, not a certainty.

## 11_Demand_Response_Savings.png

Simulated saving from shifting 10% of each building's peak load for 4 hours a day (ToU tariff): median 3.9% of the bill. A plan made from the forecast keeps a median 76% of what a perfect forecast would save. These are simulations, not measured savings — proving them needs a pilot on a real building.

## 12_Error_vs_Building_Size.png

Hourly CV(RMSE) against floor area for 100 buildings (Spearman ρ = -0.27, p = 0.01) — a relationship between building size and forecast error.
