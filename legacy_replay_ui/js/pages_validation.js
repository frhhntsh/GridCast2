// "Validated on real buildings" — results of validation/validate_bdg2.py (100 buildings) and validate_cubems.py (Bangkok office).
import { h, nf, rm } from './dom.js';
import { S } from './store.js';
import { make, afterMount, COL } from './charts.js';
import { section, card, stat, chartBox } from './ui.js';

const f1 = (x) => nf(x, 1);
const USE_COL = { Office: COL.orange, 'Entertainment/public assembly': COL.purple, 'Lodging/residential': COL.skyDeep, Retail: COL.ok };

function bdgSection(B) {
  const X = B.XGBoost, E = B.extra, sy = B.system, n = E.n;
  const wins = B.best_model_counts, win = (k) => wins[k] || 0;
  const headline = h('div', { class: 'grid g4' },
    stat('Median hourly error', f1(X['CV_RMSE_median_%']) + '%', `CV(RMSE), typical building · naive last-hour guess: ${f1(B.naive_lag1['CV_RMSE_median_%'])}%`, 'sky'),
    stat('Pass ASHRAE hourly test', `${Math.round(X['ASHRAE_G14_pass_%'])} of ${n}`, 'CV(RMSE) ≤ 30% and bias within ±10%', 'lilac'),
    stat('Beat the naive guess', `${E.beats_naive} of ${n}`, 'hour-ahead, same building, unseen year', 'peach'),
    stat('Peak charge error (ToU)', f1(sy['MD_error_ToU_median_%']) + '%', `typical month · worst 10% of buildings: ${f1(E.md_tou_p90)}%`));

  const useRows = Object.entries(B.by_use_table);
  const byUse = card('', h('h3', null, 'By type of building'),
    h('table', { class: 'tbl', style: 'margin-top:8px' }, h('thead', null, h('tr', null, ['Type', 'Buildings', 'Median error', 'Pass', 'Peak error', 'Bill error'].map((x, k) => h('th', { class: k ? 'r' : '' }, x)))),
      h('tbody', null, useRows.map(([u, r]) => h('tr', null, h('td', null, u), h('td', { class: 'r' }, r.n), h('td', { class: 'r' }, f1(r.cv_median) + '%'), h('td', { class: 'r' }, Math.round(r.pass_pct) + '%'), h('td', { class: 'r' }, f1(r.md_err_median) + '%'), h('td', { class: 'r' }, f1(r.bill_err_median) + '%'))))),
    h('p', { class: 'tiny', style: 'margin-top:10px' }, `Retail is not represented: only 4 retail buildings passed the data-quality screen and none was drawn. ${B.protocol}.`));

  const { box, canvas } = chartBox();
  const D = B.dist, cap = 40, over = D.cv.filter((v) => v > cap).length;
  afterMount(() => {
    const uses = [...new Set(D.use)];
    make(canvas, 'scatter', { datasets: [
      ...uses.map((u) => ({ label: u, data: D.cv.map((y, i) => ({ x: D.naive[i], y })).filter((_, i) => D.use[i] === u), backgroundColor: USE_COL[u] || COL.soft, pointRadius: 5, pointHoverRadius: 7 })),
      { type: 'line', label: 'same error as the naive guess', data: [{ x: 0, y: 0 }, { x: cap, y: cap }], borderColor: COL.ink, borderDash: [6, 5], borderWidth: 2, pointRadius: 0 }] },
    { interaction: { mode: 'nearest', intersect: true }, plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: model ${nf(c.parsed.y, 1)}% vs naive ${nf(c.parsed.x, 1)}%` } } },
      scales: { x: { type: 'linear', min: 0, max: cap, title: { display: true, text: 'naive last-hour guess — error CV(RMSE) %' }, grid: { color: COL.grid } }, y: { type: 'linear', min: 0, max: cap, title: { display: true, text: 'GridCast model (XGBoost) — error CV(RMSE) %' } } } });
  });
  const scatter = card('', h('h3', null, 'Every building: model vs naive guess'), h('p', { class: 'tiny', style: 'margin:4px 0 8px' }, `Each dot is one building. Dots below the dashed line: the model beat the naive guess.${over ? ` ${over} building${over > 1 ? 's' : ''} above ${cap}% not shown.` : ''}`), box);

  const honest = card('peach tilt2', h('h3', null, 'The honest reading'), h('ul', { style: 'padding-left:18px;margin:8px 0 0;display:grid;gap:8px' }, [
    `The method works: ${Math.round(X['ASHRAE_G14_pass_%'])}% of buildings pass the hourly test and the typical error is ${f1(X['CV_RMSE_median_%'])}%.`,
    `But the naive last-hour guess is already strong on many buildings (median ${f1(B.naive_lag1['CV_RMSE_median_%'])}%). The model beats it in ${E.beats_naive} of ${n}, by a median of about ${nf((1 - X['CV_RMSE_median_%'] / B.naive_lag1['CV_RMSE_median_%']) * 100)}%. The model’s advantage is biggest where the naive guess is worst: about ${nf(E['gain_volatile_quarter_%'])}% better in the most volatile quarter of buildings, versus ${nf(E['gain_calmest_quarter_%'])}% in the calmest.`,
    `${E.failed_ashrae} building${E.failed_ashrae === 1 ? '' : 's'} fail${E.failed_ashrae === 1 ? 's' : ''} (worst: ${f1(E.worst_cv)}% error). ${E.fail_erratic} ${E.fail_erratic === 1 ? 'is an erratic building' : 'are erratic buildings'} where even the naive guess is off by more than 30% (${E.fail_erratic_entertainment} entertainment venues), ${E.fail_level_shift} ${E.fail_level_shift === 1 ? 'is a level shift between years (large bias)' : 'are level shifts between years (large bias)'}, and ${E.fail_other} ${E.fail_other === 1 ? 'is an ordinary building' : 'are ordinary buildings'} where the model simply did worse. In all, the model was worse than the naive guess in ${E.worse_than_naive} of ${n} buildings — check those before trusting alerts.`,
    `No single model wins: CatBoost was best in ${win('CatBoost')} buildings, LightGBM in ${win('LightGBM')} and XGBoost in ${win('XGBoost')}. On the SEWA utility series XGBoost won — so GridCast should benchmark and pick per building.`,
    `Weather: removing it changes the hour-ahead error by ${nf(B.weather_effect_h1['median_%_worse_without_weather'], 1)}% (median) — no help. For a day-ahead forecast it helps by ${nf(B.weather_effect_h24['median_%_worse_without_weather'], 1)}% in ${Math.round(B.weather_effect_h24['share_of_buildings_helped_%'])}% of buildings: real but modest.`,
    `The 90% “expected range” held ${f1(sy['interval_coverage_median_%'])}% of the time (middle 80% of buildings: ${f1(E.coverage_p10)}–${f1(E.coverage_p90)}%).`,
    `Alerts are the weak spot: they caught ${nf(E.alert_recall_median)}% of real new monthly peaks, but only ${nf(E.alert_precision_median)}% of alerts were real (medians).`,
    `Modelled demand-response saving (shift to quiet hours, 10% flexible load): ${f1(E.dr_realistic_pct_of_bill_median)}% of the bill; a forecast-planned scheme keeps about ${nf(E.dr_realistic_over_perfect_median * 100)}% of the perfect-forecast ceiling. Savings are simulated, never measured.`].map((x) => h('li', null, x))));

  return h('div', null,
    section(`Across ${n} real commercial buildings`, 'BDG2 (Building Data Genome Project 2): hourly electricity from real buildings, trained on 2016 and tested on the unseen 2017 — the same recipe GridCast uses, trained separately for each building.'),
    headline, h('div', { class: 'grid g-wide', style: 'margin-top:20px' }, scatter, byUse), h('div', { style: 'margin-top:20px' }, honest));
}

export function validationSection() {
  const V = S.validation;
  if (!V || !V.cubems) return null;
  const C = V.cubems, A = C.accuracy, X = A.XGBoost, N = A['Naive (lag-1)'], G = C.gridcast, ToU = G.tariffs['MV ToU'], Gen = G.tariffs['MV General'];
  const Z = C.zero_shot_SEWA_to_CUBEMS, ZT = C.same_features_trained_on_the_building, hist = C.history_needed_XGBoost, SH = C.load_shares, L = C.lunch_effect;

  const headline = h('div', { class: 'grid g4' },
    stat('Hourly CV(RMSE)', f1(X['CV_RMSE_%']) + '%', `limit 30% (ASHRAE Guideline 14) · naive last-hour guess: ${f1(N['CV_RMSE_%'])}%`, 'sky'),
    stat('Bias (NMBE)', (X['NMBE_%'] > 0 ? '+' : '') + nf(X['NMBE_%'], 2) + '%', 'limit ±10% · over- and under-forecasts cancel out', 'lilac'),
    stat('Peak-hour F1', nf(G.peak_hour_F1, 2), 'finding the building’s busiest 10% of hours', 'peach'),
    stat('Range coverage', f1(G['interval_coverage_%']) + '%', 'of real hours fell inside the 90% “expected range”'));

  const tr = (label, a, b) => h('tr', null, h('td', null, label), h('td', { class: 'r' }, a), h('td', { class: 'r' }, b));
  const promises = card('', h('h3', null, 'What GridCast promises vs what happened'),
    h('p', { class: 'tiny', style: 'margin:4px 0 8px' }, `Tested on ${nf(C.rows.test_hours)} unseen hours (${C.protocol.test}). Peak window for ToU = 2–10 PM weekdays.`),
    h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['', 'MV ToU', 'MV General'].map((x, k) => h('th', { class: k ? 'r' : '' }, x)))),
      h('tbody', null,
        tr('Monthly peak (MD) error — average', f1(ToU['MD_error_mean_%']) + '%', f1(Gen['MD_error_mean_%']) + '%'),
        tr('Monthly peak (MD) error — worst month', f1(ToU['MD_error_max_%']) + '%', f1(Gen['MD_error_max_%']) + '%'),
        tr('Monthly bill error', nf(ToU['bill_error_mean_%'], 2) + '%', nf(Gen['bill_error_mean_%'], 2) + '%'),
        tr('Alerts: caught real new peaks', `${nf(ToU['peak_recall_%'])}%`, `${nf(Gen['peak_recall_%'])}%`),
        tr('Alerts: were real', `${nf(ToU['alert_precision_%'])}%`, `${nf(Gen['alert_precision_%'])}%`),
        tr('Saving, realistic (plan from forecast)', rm(ToU.dr_saving_realistic_RM), rm(Gen.dr_saving_realistic_RM)),
        tr('Saving, ceiling (perfect forecast)', rm(ToU.dr_saving_perfect_RM), rm(Gen.dr_saving_perfect_RM)))),
    h('p', { class: 'tiny', style: 'margin-top:10px' }, `Savings use the “shift to quiet hours” plan with ${nf(ToU.dr_flex_kW)} kW of flexible load over ${ToU.months} test months. MV General is weaker: this building’s highest peak is the 8 AM start-up ramp, which is hard to forecast one hour ahead.`));

  const names = ['XGBoost', 'LightGBM', 'CatBoost', 'Blend', 'Naive (lag-1)', 'Seasonal naive (lag-24)', 'Seasonal naive (lag-168)'];
  const models = card('', h('h3', null, 'The models on this building'),
    h('table', { class: 'tbl', style: 'margin-top:8px' }, h('thead', null, h('tr', null, ['Model', 'MAE (kW)', 'CV(RMSE)', 'NMBE', 'Passes G14'].map((x, k) => h('th', { class: k ? 'r' : '' }, x)))),
      h('tbody', null, names.map((n) => h('tr', null, h('td', null, n), h('td', { class: 'r' }, f1(A[n].MAE)), h('td', { class: 'r' }, f1(A[n]['CV_RMSE_%']) + '%'), h('td', { class: 'r' }, nf(A[n]['NMBE_%'], 2) + '%'), h('td', { class: 'r ' + (A[n].ASHRAE_G14_hourly_pass ? 'good' : 'bad') }, A[n].ASHRAE_G14_hourly_pass ? 'yes' : 'no'))))));

  const c1 = chartBox('short'), c2 = chartBox('short'), c3 = chartBox();
  const mo = Object.entries(ToU.monthly), prof = SH.weekday_profile_kW;
  afterMount(() => {
    make(c1.canvas, 'bar', { labels: mo.map(([m]) => m), datasets: [
      { label: 'Actual monthly peak', data: mo.map(([, v]) => v.actual_md), backgroundColor: COL.sky, borderRadius: 6 },
      { label: 'GridCast forecast', data: mo.map(([, v]) => v.forecast_md), backgroundColor: COL.orange, borderRadius: 6 }] }, { scales: { y: { title: { display: true, text: 'kW (ToU peak window)' }, beginAtZero: true } } });
    make(c2.canvas, 'line', { labels: Object.keys(hist).map((k) => `${k} mo`), datasets: [{ label: 'CV(RMSE) %', data: Object.values(hist).map((v) => +v['CV_RMSE_%'].toFixed(1)), borderColor: COL.purple, backgroundColor: COL.purple, borderWidth: 3, pointRadius: 5, tension: .25 }] },
      { plugins: { legend: { display: false } }, scales: { y: { title: { display: true, text: 'error (CV(RMSE) %)' }, beginAtZero: true } } });
    make(c3.canvas, 'bar', { labels: Array.from({ length: 24 }, (_, k) => k), datasets: [
      { label: 'Aircond', data: prof.ac_kw, backgroundColor: COL.orange, stack: 's' }, { label: 'Lighting', data: prof.light_kw, backgroundColor: COL.sky, stack: 's' }, { label: 'Plug loads', data: prof.plug_kw, backgroundColor: '#B9A8F5', stack: 's' }] },
    { scales: { x: { stacked: true, title: { display: true, text: 'hour of day (weekdays)' } }, y: { stacked: true, title: { display: true, text: 'average kW' } } } });
  });

  const transfer = card('peach tilt2', h('h3', null, 'Does the SEWA-trained model work on a real building as-is?'),
    h('p', { style: 'margin-top:6px' }, h('b', null, 'No. '), `Applied directly (rescaled to the building’s size) the SEWA model gets CV(RMSE) ${f1(Z['CV_RMSE_%'])}%, bias ${(Z['NMBE_%'] > 0 ? '+' : '') + f1(Z['NMBE_%'])}% and R² ${nf(Z.R2, 2)} — it fails the 30% test. The same recipe trained on this building’s own history: ${f1(ZT['CV_RMSE_%'])}%.`),
    h('p', { style: 'margin-top:10px' }, 'So what is validated is the ', h('b', null, 'method'), ': GridCast must be trained per building. The SEWA model is the prototype, not something to copy onto other buildings.'));
  const shares = card('sky', h('h3', null, 'What the real building says about the what-if assumptions'),
    h('p', { style: 'margin-top:6px' }, `Measured shares of this building’s load: aircond ${f1(SH['overall_%'].ac_kw)}%, lighting ${f1(SH['overall_%'].light_kw)}%, plug loads ${f1(SH['overall_%'].plug_kw)}%. The What-if default of about half for the aircond is in line with this.`),
    h('p', { style: 'margin-top:10px' }, h('b', null, 'A real rebound: '), `the building lets its aircond fall at lunch (${nf(L.ac_11h)} → ${nf(L.ac_12h)} kW) and the whole building then jumps to ${nf(L.total_13h)} kW at 1 PM — higher than at 11 AM (${nf(L.total_11h)} kW). That is the “snap-back” the What-if tab warns about.`));
  const limits = card('', h('h3', null, 'What this does not prove'), h('ul', { style: 'padding-left:18px;margin:8px 0 0;display:grid;gap:6px' }, [
    'BDG2 sites are in North America and Europe, so it shows the method generalises across building types — not that Malaysian buildings behave the same. CU-BEMS is the tropical check, but it is one building.',
    'Buildings with poor or flat-lined meter data were screened out first, so results apply to buildings with decent data.',
    `CU-BEMS: only ${nf(C.rows.test_hours)} test hours (July – 22 October 2019); the supplied 2019Floor6.csv is truncated, and about 6 weeks are missing in Oct–Nov 2018.`,
    'Hourly averages, not TNB’s half-hour peaks. Demand-response savings are simulated — proving them needs a pilot on a real building.',
    'No Malaysian building data yet: even 6–12 months from one would be the strongest next step.'].map((x) => h('li', null, x))));

  const first = V.bdg2 ? bdgSection(V.bdg2) : card('', h('div', { style: 'display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap' }, h('h3', null, 'Many buildings: BDG2'), h('span', { class: 'tag watch' }, 'NOT RUN YET')),
    h('p', { style: 'margin-top:6px' }, 'Run validation/validate_bdg2.py on the real BDG2 files, then validation/export_for_web.py, to fill this in.'));

  return h('div', null,
    section('Validated on real buildings', 'The SEWA demo is one utility network, so the method was tested on real buildings: first 100 commercial buildings for breadth, then one tropical office in Bangkok for climate and load detail.'),
    first,
    section('One tropical office: CU-BEMS, Bangkok', 'A 7-storey office building at Chulalongkorn University: tropical climate like Malaysia’s, peak load around 700–880 kW. Trained on 12 months, tested on the unseen months after.'),
    headline, h('div', { class: 'grid g-wide', style: 'margin-top:20px' }, promises, models),
    h('div', { class: 'grid g2', style: 'margin-top:20px' }, card('', h('h3', null, 'Monthly peak: real vs forecast'), c1.box), card('', h('h3', null, 'How much history does a building need?'), c2.box)),
    h('div', { class: 'grid g-wide', style: 'margin-top:20px' }, card('', h('h3', null, 'Where this building’s electricity goes (weekday average)'), c3.box), h('div', { style: 'display:grid;gap:20px' }, transfer, shares)),
    h('div', { style: 'margin-top:20px' }, limits));
}
