# SEWA demo dataset – thesis figures (train 2020 → test 2021, hour-ahead)

Figure captions with the numbers used in each figure (copy into the thesis; edit the wording as needed).

## 1_Regression_Metrics.png

Regression accuracy of the three gradient-boosting models on the unseen 2021 test year (hour-ahead). XGBoost: MAE 15.30 MW, RMSE 20.85 MW, MAPE 1.05%, R² 0.9983; LightGBM RMSE 21.29 MW; CatBoost RMSE 27.73 MW. R² panel axis starts at 0.99 because all values are close to 1.

## 2_Peak_Detection_F1.png

Detection of peak hours (demand ≥ 2103 MW, the 90th percentile of the 2020 training year) on the 2021 test year; 13.7% of 2021 hours exceed this threshold because 2021 demand was higher than 2020. XGBoost: precision 0.967, recall 0.925, F1 0.946.

## 3_Error_Distribution.png

Distribution of hour-ahead forecast errors (actual − XGBoost forecast) over 8,760 test hours: mean +4.76 MW (bias), standard deviation 20.30 MW, 95% of errors within ±41.4 MW.

## 4_Scatter_Actual_vs_Pred.png

Actual vs XGBoost-predicted hourly load for the 2021 test year (8,760 points); the dashed line is perfect prediction. R² = 0.9983.

## 5_Monthly_MAE.png

Monthly MAE of the XGBoost forecast in 2021. Lowest in Jan (8.2 MW), highest in Oct (22.4 MW). The three highest months are Oct, May, Jul; the cause was not investigated (error grows with load level, which is higher in the warm months).

## 6_Confusion_Matrix.png

Confusion matrix for peak-hour detection (XGBoost, threshold 2103 MW = 2020 training-year 90th percentile; 13.7% of 2021 hours are above it): 1,114 of 1,204 true peak hours were found (recall 0.925); 38 normal hours were wrongly flagged (precision 0.967).

## 7_Load_Heatmap.png

Average SEWA load by day of week and hour in 2021. Demand peaks around 14:00 and is lowest around 06:00; Friday is clearly lower than the other days (1415 MW vs 1499 MW for the rest), which is why the model uses a Friday feature.

## 9_Actual_vs_Forecast_Week.png

Actual and XGBoost hour-ahead forecast for one week (14–20 June 2021) with the 90% expected range. Over the whole 2021 test year the range contained the actual load 94.9% of the time (target 90%).

## 10_Baseline_Comparison.png

Machine-learning models vs naive baselines on the 2021 test year. XGBoost RMSE 20.8 MW vs 49.8 MW for repeating the last hour and 68.5 MW for repeating the same hour yesterday.

## 8_Feature_Importance.png

Feature importance (XGBoost gain share) of the model trained on 2020 and evaluated on 2021. The three most important features are Demand 1 h ago (70.9%), Same hour yesterday (15.5%) and Mean of last 24 h (10.2%): hour-ahead forecasting leans almost entirely on recent demand. Weather features together account for 0.2% (among the top 15).
