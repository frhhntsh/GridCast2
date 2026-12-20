// End-to-end check of the forward-looking system on the demo buildings: stand at the 12th of each month, train only on what happened before,
// project this month's bill and peak demand, then compare with the real month.   node tests/live_check.mjs [--save file.json]
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { startXgb } from './xgb_node.mjs';
import { trainPipeline } from '../public/js/forecast.js';
import { buildLive, nextHourStatus, dailyOutlook } from '../public/js/live.js';
import { TARIFF_PRESETS, makeTimeline, peakMask, mdMaskFor, monthlyBills } from '../public/js/engine.js';
const xgb = process.argv.includes('--engine') && process.argv[process.argv.indexOf('--engine') + 1] === 'xgboost' ? await startXgb() : null;   // --engine xgboost = train through the local XGBoost server
const H = 3.6e6, save = process.argv.includes('--save') ? process.argv[process.argv.indexOf('--save') + 1] : null;
const D = JSON.parse(fs.readFileSync(new URL('../public/data/demo_datasets.json', import.meta.url))).datasets, tariff = { ...TARIFF_PRESETS.mvtou };
const results = [];
for (const d of D) {
  const startMs = Date.parse(d.start + ':00Z'), scale = d.scale_to_building ? 2000 / Math.max(...d.values.filter((v) => v != null)) : 1, y = Float64Array.from(d.values, (v) => (v == null ? NaN : v * scale));
  console.log(`\n${d.name}`); console.log('cut-off (12th, 08:00)   projected bill   actual bill   error | projected MD  actual MD  error | energy error');
  const first = new Date(startMs); for (let mo = 0; mo < 24; mo++) {
    const ms0 = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + mo, 1), cutMs = ms0 + 11 * 864e5 + 8 * H, O = Math.round((cutMs - startMs) / H), nextM = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + mo + 1, 1);
    const monthEndIdx = Math.round((nextM - startMs) / H) - 1; if (O < 24 * 90 || monthEndIdx >= y.length) continue;
    const act = y.slice(Math.round((ms0 - startMs) / H), monthEndIdx + 1); let miss = 0; for (const v of act) if (!(v === v)) miss++; if (miss > 24) continue;         // need a (nearly) complete real month to compare with
    const model = trainPipeline(y.slice(0, O + 1), startMs, xgb ? { trainer: xgb.trainer, params: xgb.params, engine: xgb.engine } : {}, () => {}), live = buildLive({ y, startMs, O, model, tariff });
    const tl = makeTimeline(ms0, live.cur.tl.nDays), pm = peakMask(tl, tariff), md = mdMaskFor(tl, tariff, pm), real = monthlyBills(Float64Array.from(act, (v, j) => (v === v ? v : live.cur.kw[j])), tl, pm, md, tariff)[0], p = live.cur.bills.projected;
    assert.equal(live.cur.tl.nDays, tl.nDays); assert.equal(live.cur.from, O + 1 - Math.round((ms0 - startMs) / H)); assert.equal(live.risk.length, 168);
    const e = (a, b) => ((a / b - 1) * 100); const r = { dataset: d.id, month: live.cur.label, projBill: p.total, realBill: real.total, billErr: e(p.total, real.total), projMd: p.mdKw, realMd: real.mdKw, mdErr: e(p.mdKw, real.mdKw), kwhErr: e(p.kwh, real.kwh), mdSoFar: live.cur.mdSoFar };
    results.push(r); console.log(r.month.padEnd(22), `RM ${p.total.toFixed(0).padStart(9)}  RM ${real.total.toFixed(0).padStart(9)} ${(r.billErr >= 0 ? '+' : '') + r.billErr.toFixed(1) + '%'}`.padEnd(40), `| ${p.mdKw.toFixed(0).padStart(8)} ${real.mdKw.toFixed(0).padStart(10)} ${(r.mdErr >= 0 ? '+' : '') + r.mdErr.toFixed(1) + '%'}`.padEnd(30), `| ${(r.kwhErr >= 0 ? '+' : '') + r.kwhErr.toFixed(1)}%`);
    nextHourStatus(live); dailyOutlook(live);
  }
}
const abs = (a) => a.map(Math.abs), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
for (const id of ['sewa', 'cubems']) { const r = results.filter((x) => x.dataset === id); if (r.length) console.log(`\n${id}: mean |bill error| ${mean(abs(r.map((x) => x.billErr))).toFixed(1)}%  mean |peak (MD) error| ${mean(abs(r.map((x) => x.mdErr))).toFixed(1)}%  mean |energy error| ${mean(abs(r.map((x) => x.kwhErr))).toFixed(1)}%  over ${r.length} mid-month cut-offs`); }
if (save) { fs.writeFileSync(save, JSON.stringify(results, null, 1)); console.log('saved', save); }
if (xgb) xgb.stop();
console.log('\nLIVE OK');
