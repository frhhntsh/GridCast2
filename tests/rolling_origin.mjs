// True out-of-sample check of the live forecasting path: train at several cut-off dates, forecast the next 7 days, compare with what really happened,
// with the calibrated ranges, and with a "typical week" baseline.   node tests/rolling_origin.mjs <fixtures dir> <name> [<name> ...] [--cutoffs 8] [--save file.json]
import fs from 'node:fs';
import { startXgb } from './xgb_node.mjs';
import { trainPipeline, forecastPath, typicalProfile, bucketOf, BUCKET_LABELS, metrics, hourOf, dowOf } from '../public/js/forecast.js';
const xgb = process.argv.includes('--engine') && process.argv[process.argv.indexOf('--engine') + 1] === 'xgboost' ? await startXgb() : null;   // --engine xgboost = train through the local XGBoost server
const args = process.argv.slice(2), flag = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d), dir = args[0], cut = +flag('--cutoffs', 8), save = flag('--save', null);
const names = args.slice(1).filter((a, i) => !a.startsWith('--') && !(args[i] && args[i].startsWith('--') && ['--cutoffs', '--save', '--engine'].includes(args[i])));
const out = {};
for (const name of names) {
  const d = JSON.parse(fs.readFileSync(`${dir}/${name}.json`)), y = Float64Array.from(d.values, (v) => (v == null ? NaN : v)), startMs = Date.parse(d.start.replace(' ', 'T') + 'Z'), n = y.length;
  const acc = BUCKET_LABELS.map(() => ({ a: [], p: [], b: [], inside: 0, c: 0 })); let trained = 0;
  for (let j = 0; j < cut; j++) {
    const O = n - 1 - 168 * (j + 1); if (O < 24 * 60) break; const ytr = y.slice(0, O + 1);
    let model; try { model = trainPipeline(ytr, startMs, xgb ? { trainer: xgb.trainer, params: xgb.params, engine: xgb.engine } : {}, () => {}); } catch (e) { continue; } trained++;
    const path = forecastPath(model, y, startMs, O, 168), prof = typicalProfile(y, O, startMs, 4);
    for (let k = 1; k <= 168; k++) {
      const t = O + k, a = y[t]; if (!(a === a)) continue; const b = bucketOf(k), pr = path[k - 1], [lo, hi] = model.intervals[b];
      acc[b].a.push(a); acc[b].p.push(pr); acc[b].b.push(prof[dowOf(startMs, t) * 24 + hourOf(startMs, t)]); acc[b].c++; if (a >= pr * (1 + lo) && a <= pr * (1 + hi)) acc[b].inside++;
    }
  }
  const rows = acc.map((x, b) => { if (!x.a.length) return null; const m = metrics(Float64Array.from(x.a), Float64Array.from(x.p)), bm = metrics(Float64Array.from(x.a), Float64Array.from(x.b)); return { horizon: BUCKET_LABELS[b], n: x.a.length, cv_rmse: m.cv_rmse, nmbe: m.nmbe, typical_week_cv_rmse: bm.cv_rmse, gain_vs_typical_week_pct: (1 - m.cv_rmse / bm.cv_rmse) * 100, coverage90: (x.inside / x.c) * 100 }; });
  out[name] = { cutoffs_trained: trained, rows };
  console.log(`\n${name}  (${trained} cut-offs, real out-of-sample)`);
  console.log('horizon'.padEnd(16), 'hours'.padStart(6), 'CV(RMSE)'.padStart(9), 'NMBE'.padStart(7), 'typical-wk'.padStart(11), 'gain'.padStart(7), '90% range coverage'.padStart(20));
  for (const r of rows) if (r) console.log(r.horizon.padEnd(16), String(r.n).padStart(6), (r.cv_rmse.toFixed(1) + '%').padStart(9), (r.nmbe.toFixed(1) + '%').padStart(7), (r.typical_week_cv_rmse.toFixed(1) + '%').padStart(11), (r.gain_vs_typical_week_pct.toFixed(0) + '%').padStart(7), (r.coverage90.toFixed(0) + '%').padStart(20));
}
if (xgb) xgb.stop();
if (save) { fs.mkdirSync(save.split('/').slice(0, -1).join('/') || '.', { recursive: true }); fs.writeFileSync(save, JSON.stringify(out, null, 1)); console.log('\nsaved', save); }
