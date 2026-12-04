# CU-BEMS (Bangkok office building) – real-building validation figures

Figure captions with the numbers used in each figure (copy into the thesis; edit the wording as needed).

## 01_Load_Profile_and_Shares.png

Average weekday load profile of the 7-storey Bangkok office building (CU-BEMS). Over the whole period the aircond accounts for 53.6% of electricity, lighting 35.4% and plug loads 11.0%. At lunch the aircond falls from 294 to 78 kW and the whole building then rebounds to 587 kW at 13:00, above its 11:00 level of 449 kW — a real example of the rebound (snap-back) effect.

## 02_Load_Heatmap.png

Average building load by day of week and hour (complete hours, Jul 2018 – Oct 2019). Weekdays show a sharp 08:00 start-up and a lunch dip; weekends stay near the night-time base load (137 kW vs 296 kW on weekdays).

## 03_Accuracy_vs_Baselines.png

Accuracy of the models trained on this building's own first year and tested on the unseen months (hour-ahead). XGBoost: CV(RMSE) 10.0% and NMBE -0.12%, inside the ASHRAE Guideline 14 hourly limits (30% / ±10%); repeating the last hour gives 48.9%. All four ML variants pass; none of the naive baselines do.

## 04_Scatter_Actual_vs_Pred.png

Actual vs XGBoost-predicted hourly load on 2,665 unseen test hours; R² = 0.982.

## 05_Error_Distribution.png

Hour-ahead forecast errors on the test months: mean -0.6 kW, standard deviation 24.5 kW, 95% of errors within ±52 kW. The long tail comes from the 08:00 start-up ramp.

## 06_Actual_vs_Forecast_Week.png

Actual and hour-ahead forecast for one test week (05–05 Aug 2019). The 90% expected range contained 94.0% of all 2,665 test hours (93.7% in the saved validation run; target 90%).

## 07_Error_By_Hour.png

Mean absolute error by hour of day. On weekdays the largest error is at 8:00 (43 kW), when the building starts up, with a second bump at 13:00 (32 kW) when the aircond comes back after the lunch dip; weekend errors stay small. This is why peak alerts under a flat (all-hours) tariff are harder than under a time-of-use tariff.

## 08_Monthly_Error.png

Monthly error of the XGBoost forecast on the test months (October covers only 1–22 October). CV(RMSE) ranges from 8.8% to 10.5%, always inside the 30% limit.

## 09_Peak_Detection.png

Detection of peak hours (load ≥ 580 kW, the 90th percentile of the training period). XGBoost: precision 0.87, recall 0.88, F1 0.87.

## 10_Confusion_Matrix.png

Confusion matrix for peak-hour detection: 239 of 273 peak hours found; 36 normal hours flagged as peak.

## 11_Feature_Importance.png

Feature importance (gain share) of the XGBoost model trained on the building's first year. Top features: Same hour last week (37.3%), Hour (cos) (16.6%), Demand 1 h ago (15.7%). No outdoor weather is available in this dataset.

## 12_Monthly_Peak_Actual_vs_Forecast.png

Monthly maximum demand (the quantity that sets the TNB peak charge): actual vs GridCast forecast. Under the ToU tariff (peak window 14:00–22:00 weekdays) the mean error is 1.2% (worst month 1.9%); under the flat MV General tariff it is 4.4% (worst 9.5%) because the highest peak is the 08:00 start-up ramp.

## 13_Bill_and_Alerts.png

Left: monthly bill (RP4 MV ToU tariff) from the forecast vs the real meter, mean error 0.72%. Right: peak alerts — under ToU they caught 89% of real new monthly peaks and 52% of alerts were real; under the flat tariff 33% / 33%.

## 14_Demand_Response_Savings.png

Simulated saving from shifting 79 kW (10% of the peak) of flexible load for 4 hours a day. Under ToU: RM 31,357 realistic vs RM 31,357 with a perfect forecast (6.5% of the bill). Under the flat tariff forecast error halves the saving (RM 14,225 vs RM 29,036). These are simulations, not measured savings.

## 15_History_Needed.png

Test error as a function of the amount of training history. One month of data gives CV(RMSE) 18.6%, three months 12.6%, six months 10.7% and ten months 10.1%; most of the benefit arrives within about 3–6 months.

## 16_Transfer_SEWA_Model_vs_Own_Building.png

A model trained on the SEWA utility data and applied as-is to this building (rescaled to its size) reaches CV(RMSE) 49.8% and bias +13.1% (R² 0.55) and fails the ASHRAE limits; the same recipe trained on the building's own history reaches 10.6%. The method transfers; the trained model does not — each building needs its own model.

## 17_Load_Shares.png

Measured shares of electricity by end use in the Bangkok office: aircond 53.6% of all hours and 51.9% in the weekday 14:00–22:00 window; lighting 35.4% / 38.8%; plug loads 11.0% / 9.3%. These support the what-if default of about half the load for the aircond.
