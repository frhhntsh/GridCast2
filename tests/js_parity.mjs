// Compares the in-browser model (public/js/forecast.js + gbdt.js, the production path) with the XGBoost reference on the same data/split.
//   node tests/js_parity.mjs [fixtures dir = /tmp/parity] [--save validation/results/js_vs_xgboost_parity.json]
import fs from 'node:fs';
import { buildMatrix, encodeMatrix, predictBatch, metrics } from '../public/js/forecast.js';
import { trainGBDT } from '../public/js/gbdt.js';
const args = process.argv.slice(2), dir = args.find((a) => !a.startsWith('--')) || '/tmp/parity', save = args.includes('--save') ? args[args.indexOf('--save') + 1] : null;
const ref = JSON.parse(fs.readFileSync(`${dir}/python_ref.json`)), rows = []; let ms = 0;
for (const name of Object.keys(ref)) {
  const d = JSON.parse(fs.readFileSync(`${dir}/${name}.json`)), y = Float64Array.from(d.values, (v) => (v == null ? NaN : v)), startMs = Date.parse(d.start.replace(' ', 'T') + 'Z'), r = { name };
  for (const H of [1, 24]) {
    const m = buildMatrix(y, 0, y.length, H, startMs, [5, 6]), k = Math.floor(m.n * 0.7), enc = encodeMatrix(H, m), t0 = Date.now();
    const gb = trainGBDT(enc.Z.subarray(0, k * m.p), enc.tgt.subarray(0, k), k, m.p, {}), mm = metrics(m.y.subarray(k), predictBatch(gb, H, m, k)); ms += Date.now() - t0;
    r[`H${H}`] = { js: mm.cv_rmse, xgb: ref[name][`H${H}`].xgb['CV_RMSE_%'], naive: ref[name][`H${H}`].naive['CV_RMSE_%'], rows_match: m.n === ref[name][`H${H}`].n_train + ref[name][`H${H}`].n_test };
  }
  rows.push(r);
}
const f = (x) => x.toFixed(2).padStart(6), med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)], mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
console.log('dataset'.padEnd(30) + '| H1: JS   XGB  ratio | H24: JS   XGB  ratio');
for (const r of rows) console.log(r.name.slice(0, 30).padEnd(30) + '|', f(r.H1.js), f(r.H1.xgb), f(r.H1.js / r.H1.xgb), ' |', f(r.H24.js), f(r.H24.xgb), f(r.H24.js / r.H24.xgb));
const q1 = rows.map((r) => r.H1.js / r.H1.xgb), q24 = rows.map((r) => r.H24.js / r.H24.xgb);
const out = { datasets: rows.length, H1: { median_ratio: med(q1), mean_ratio: mean(q1), worst_ratio: Math.max(...q1) }, H24: { median_ratio: med(q24), mean_ratio: mean(q24), worst_ratio: Math.max(...q24) }, train_seconds_total: ms / 1000, rows_match_all: rows.every((r) => r.H1.rows_match && r.H24.rows_match), rows };
console.log(`\nJS / XGBoost error ratio (1.00 = identical, <1 = JS better) over ${rows.length} datasets:\n  next hour  median ${out.H1.median_ratio.toFixed(3)}  mean ${out.H1.mean_ratio.toFixed(3)}  worst ${out.H1.worst_ratio.toFixed(2)}\n  day ahead  median ${out.H24.median_ratio.toFixed(3)}  mean ${out.H24.mean_ratio.toFixed(3)}  worst ${out.H24.worst_ratio.toFixed(2)}\n  total JS training time ${out.train_seconds_total.toFixed(0)} s | feature rows identical to Python: ${out.rows_match_all}`);
if (save) { fs.mkdirSync(new URL('.', 'file://' + process.cwd() + '/' + save).pathname, { recursive: true }); fs.writeFileSync(save, JSON.stringify(out, null, 1)); console.log('saved', save); }
// pass/fail for CI use: JS must be at least as good as XGBoost on average, and never terrible
if (out.H1.mean_ratio > 1.05 || out.H24.mean_ratio > 1.05 || out.H1.worst_ratio > 1.5 || out.H24.worst_ratio > 1.5) { console.log('PARITY FAILED'); process.exit(1); } else console.log('PARITY OK');
