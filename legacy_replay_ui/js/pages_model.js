// Page: Model & evidence – how good is the model GridCast just trained on YOUR building, and how well does the method work in general.
import { h, nf, rm, kw, fmtDate } from './dom.js';
import { S, MODES } from './store.js';
import { BUCKET_LABELS } from './forecast.js';
import { hooks, section, card, stat, callout, chartBox } from './ui.js';
import { validationSection } from './pages_validation.js';

let bench = null, benchLoading = false;
function loadBench() { if (bench || benchLoading) return; benchLoading = true; fetch('data/gridcast_data.json?v=2').then((r) => r.json()).then((d) => { bench = d.benchmark; hooks.rerender(); }).catch(() => { benchLoading = false; }); }
const lvl = { good: ['ok', 'Model ready'], ok: ['watch', 'Use with care'], weak: ['alert', 'Weak model'] };

function yourModel() {
  const m = S.model, v = S.verdict, i = m.info, h1 = m.H1.holdout, h24 = m.H24.holdout, n1 = m.H1.baseline, n24 = m.H24.baselineMetrics;
  const base24 = { lag24: 'same hour yesterday', lag168: 'same hour last week', avg: 'average of yesterday and last week' }[m.H24.baseline];
  const rows = m.byBucket.map((b, k) => (b ? h('tr', null, h('td', null, BUCKET_LABELS[k]), h('td', { class: 'r' }, nf(b.cv_rmse, 1) + '%'), h('td', { class: 'r' }, nf(b.nmbe, 1) + '%'), h('td', { class: 'r' }, m.blend[k] >= 1 ? 'model' : m.blend[k] <= 0 ? 'typical week' : `${Math.round(m.blend[k] * 100)}% model`), h('td', { class: 'r' }, b.coverage == null ? '—' : nf(b.coverage, 0) + '%')) : null));
  const d = S.data.report && S.data.report.summary, c = S.data.report && S.data.report.clean;
  return h('div', null, section('Your model', `Trained just now on ${nf(i.nDays)} days of ${S.settings.building} and tested on its most recent ${i.holdoutDays} days — data it had not seen.`),
    h('div', { class: 'grid g4' },
      stat('Next-hour error', nf(h1.cv_rmse, 1) + '%', `CV(RMSE); “repeat the last hour” gives ${nf(n1.cv_rmse, 1)}%`, 'sky'), stat('Next-hour bias', (h1.nmbe > 0 ? '+' : '') + nf(h1.nmbe, 2) + '%', 'ASHRAE hourly limits: error ≤ 30%, bias within ±10%', 'lilac'),
      stat('Day-ahead error', nf(h24.cv_rmse, 1) + '%', `“${base24}” gives ${nf(n24.cv_rmse, 1)}%`, 'peach'), stat('Verdict', lvl[v.level][1], v.pass ? 'passes the ASHRAE hourly test' : 'does not pass the ASHRAE hourly test')),
    h('div', { style: 'margin-top:14px' }, callout(v.text, ' ', m.H1.useModel ? 'The next-hour forecast uses the learned model.' : 'The next-hour forecast uses the simpler “repeat the last hour” method, because the model was not better.', ' ', m.H24.useModel ? 'The day-ahead forecast uses the learned model.' : `The day-ahead forecast uses the simpler “${base24}” method, because the model was not better.`)),
    h('div', { class: 'grid g-wide', style: 'margin-top:20px' },
      card('', h('h3', null, 'Accuracy by how far ahead'), h('table', { class: 'tbl', style: 'margin-top:8px' }, h('thead', null, h('tr', null, ['Looking ahead', 'Error', 'Bias', 'Forecast made from', 'Range held'].map((x, k) => h('th', { class: k ? 'r' : '' }, x)))), h('tbody', null, rows)),
        h('p', { class: 'tiny', style: 'margin-top:10px' }, 'Measured by re-forecasting your last weeks from many starting points. The “range held” column should be close to 90%.')),
      card('', h('h3', null, 'Your data'), h('ul', { class: 'todo', style: 'margin-top:8px' }, [
        d ? `${nf(d.validDays)} days of usable data, ${nf(d.completeness, 0)}% complete, longest gap ${nf(d.longestGapHours)} h.` : `${S.data.name}: built-in history of ${nf(Math.round(S.data.truth.length / 24))} days; the model sees only what is before the demo “present”.`,
        c ? `Cleaned: ${[c.zeros && c.zeros + ' zero readings', c.spikes && c.spikes + ' spikes', c.flatline && c.flatline + ' frozen-meter hours', c.interpolated && c.interpolated + ' short gaps filled'].filter(Boolean).join(', ') || 'nothing needed fixing'}.` : null,
        `Holidays / closures told to the model: ${S.settings.holidays.length}.`, `Rest days each week: ${S.settings.offDays.length ? S.settings.offDays.map((x) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][x]).join(', ') : 'none'}.`].filter(Boolean).map((x) => h('li', null, h('span', { class: 'n' }, '✓'), h('div', null, x)))))),
    h('details', { class: 'fold', style: 'margin-top:16px' }, h('summary', null, 'How GridCast forecasts (plain language)'), h('div', { style: 'padding-bottom:12px' }, h('ol', { style: 'padding-left:18px;display:grid;gap:8px' }, [
      'It reads your meter history and tidies it (spikes, dropouts, short gaps).',
      'It learns how your demand follows the last hours, yesterday, last week, the hour of day, the day of the week and rest days.',
      'It tests itself on your most recent weeks and keeps a simple method wherever the learned model is not clearly better.',
      'It forecasts one hour ahead from your latest reading, chains forward over the next day, and blends with your typical week for days 2–7.',
      'It measures its own errors at each horizon to draw the ranges and the “chance of a new monthly peak”.'].map((x) => h('li', null, x))),
      h('p', { class: 'tiny', style: 'margin-top:10px' }, 'The learning runs on your computer using a gradient-boosted-tree model written for the browser. On 14 test datasets its error was on average within 3% of the XGBoost library’s.'))));
}

function liveEvidence() {
  const V = S.validation && S.validation.live; if (!V) return null;
  const mm = V.mid_month, par = V.parity, ro = V.rolling_origin;
  const names = { sewa: 'SEWA utility (demo)', cubems: 'Bangkok office (real meter)' };
  const t1 = card('', h('h3', null, 'Does the month-end projection work?'), h('p', { class: 'tiny', style: 'margin:4px 0 8px' }, 'Standing on the 12th of each month, training only on earlier data, projecting that month’s bill and peak, then comparing with the real month.'),
    h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Building', 'Cut-offs', 'Bill error', 'Peak error'].map((x, k) => h('th', { class: k ? 'r' : '' }, x)))), h('tbody', null, Object.entries(mm.by_dataset).map(([k, v]) => h('tr', null, h('td', null, names[k] || k), h('td', { class: 'r' }, v.cutoffs), h('td', { class: 'r' }, nf(v.bill, 1) + '%'), h('td', { class: 'r' }, nf(v.peak, 1) + '%'))))),
    h('p', { class: 'tiny', style: 'margin-top:8px' }, 'Largest misses are in months when load is changing fast (spring and autumn), because the projection assumes your recent typical week continues.'));
  const rows = []; for (const [name, v] of Object.entries(ro)) v.rows.forEach((r, i) => { if (r && (i === 0 || i === 2 || i === 4)) rows.push(h('tr', null, h('td', null, i === 0 ? names[name] || name.replace('bdg2_', '').replace(/_/g, ' ') : ''), h('td', null, r.horizon), h('td', { class: 'r' }, nf(r.cv_rmse, 1) + '%'), h('td', { class: 'r' }, nf(r.typical_week_cv_rmse, 1) + '%'), h('td', { class: 'r' }, nf(r.coverage90, 0) + '%'))); });
  const t2 = card('', h('h3', null, 'Real out-of-sample accuracy of the 7-day forecast'), h('p', { class: 'tiny', style: 'margin:4px 0 8px' }, 'Trained at 8 different dates, forecast the following week, compared with what really happened.'),
    h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Building', 'Looking ahead', 'Error', '“Typical week” error', 'Range held'].map((x, k) => h('th', { class: k > 1 ? 'r' : '' }, x)))), h('tbody', null, rows)));
  return h('div', null, section('Evidence for the live forecasting', 'How the forward-looking system performs when it is tested against what actually happened.'), h('div', { class: 'grid g2' }, t1, t2),
    par ? h('div', { style: 'margin-top:16px' }, callout(`The in-browser model matches the XGBoost library: across ${par.datasets} datasets its error was ${nf(par.H1.mean_ratio, 2)}× (next hour) and ${nf(par.H24.mean_ratio, 2)}× (day ahead) XGBoost’s on average (1.00 = identical; worst case ${nf(par.H1.worst_ratio, 2)}× / ${nf(par.H24.worst_ratio, 2)}×).`)) : null);
}

function scoreboard() {
  loadBench(); if (!bench) return null; const T = bench.test, names = ['XGBoost', 'LightGBM', 'CatBoost', 'Blend (XGBoost + LightGBM)', 'Naive (lag-1)', 'Seasonal naive (lag-24)', 'Seasonal naive (lag-168)'];
  return h('div', { style: 'margin-top:26px' }, section('Library benchmark on the SEWA demo data', 'The research study behind the choice of method: models trained on 2020 and tested on the unseen 2021 (Python libraries; errors in MW for the whole utility network).'),
    card('', h('div', { style: 'overflow-x:auto' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Model', 'MAE (MW)', 'RMSE (MW)', 'MAPE', 'R²'].map((x, k) => h('th', { class: k ? 'r' : '' }, x)))), h('tbody', null, names.map((n) => h('tr', null, h('td', null, n), h('td', { class: 'r' }, nf(T[n].MAE, 2)), h('td', { class: 'r' }, nf(T[n].RMSE, 2)), h('td', { class: 'r' }, nf(T[n]['MAPE_%'], 2) + '%'), h('td', { class: 'r' }, nf(T[n].R2, 4))))))), h('p', { class: 'tiny', style: 'margin-top:10px' }, 'Full figures and tables for the thesis are in the thesis_figures folder of the project.')));
}

export function pageModel() {
  const parts = [];
  if (S.model && S.verdict) parts.push(yourModel()); else parts.push(section('Your model', null), card('', h('p', null, S.data ? 'Train the model on the Setup page to see how accurate it is for your building.' : 'Choose a building on the Setup page first.')));
  const le = liveEvidence(); if (le) parts.push(h('div', { style: 'margin-top:30px' }, le));
  const val = validationSection(); if (val) parts.push(h('div', { style: 'margin-top:30px' }, val));
  const sb = scoreboard(); if (sb) parts.push(sb);
  return h('div', null, ...parts);
}
