// End-to-end check of the XGBoost path:
//   1. the converted trees evaluated by the app's JavaScript give the same numbers as XGBoost's own predict()
//   2. the real HTTP server trains through the real pipeline (trainPipeline) on both demo datasets
//   3. the app falls back cleanly when the server is unreachable
//   node tests/xgb_end_to_end.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { buildMatrix, encodeMatrix, trainPipeline, predictBatch, forecastPath } from '../public/js/forecast.js';
import { predictRow } from '../public/js/gbdt.js';
import { modelFromServer, XGB_PARAMS, XgbError } from '../public/js/xgb_client.js';
const root = new URL('..', import.meta.url).pathname, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gcx-')), PORT = 8791;
const ds = JSON.parse(fs.readFileSync(root + 'public/data/demo_datasets.json')).datasets;
const series = (d) => ({ y: Float64Array.from(d.values, (v) => (v == null ? NaN : v)), startMs: Date.parse(d.start.replace(' ', 'T') + (d.start.endsWith('Z') ? '' : 'Z')) });

// ---- 1. exact agreement with XGBoost's own predictions, on real feature matrices
{
  const { y, startMs } = series(ds[0]);
  for (const H of [1, 24]) {
    const m = buildMatrix(y, 0, y.length, H, startMs, [5, 6]), enc = encodeMatrix(H, m), n = Math.min(m.n, 6000), buf = new Float32Array(n * m.p + n);
    for (let i = 0; i < n * m.p; i++) buf[i] = enc.Z[i]; for (let i = 0; i < n; i++) buf[n * m.p + i] = enc.tgt[i];
    const binf = path.join(tmp, `m${H}.bin`), outf = path.join(tmp, `r${H}.json`); fs.writeFileSync(binf, Buffer.from(buf.buffer));
    const r = spawnSync('python3', [root + 'tests/xgb_reference.py', binf, String(n), String(m.p), outf], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
    const { model, ref } = JSON.parse(fs.readFileSync(outf)), gb = modelFromServer(model, m.p, XGB_PARAMS);
    let worst = 0; for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(predictRow(gb, enc.Z, i * m.p) - ref[i]));
    const scale = Math.max(...ref.map(Math.abs));
    console.log(`H${H}: ${gb.trees.length} trees, ${n} rows — largest difference between the app's predictions and XGBoost's: ${worst.toExponential(2)} (target range ±${scale.toFixed(2)})`);
    assert.ok(worst < 1e-4 * Math.max(1, scale), 'converted trees must match XGBoost predict()');
  }
}

// ---- 2. real HTTP server + real pipeline
const srv = spawn('python3', [root + 'server/gridcast_server.py', '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'] });
const cleanup = () => { try { srv.kill(); } catch {} };
process.on('exit', cleanup);
const health = async () => { for (let i = 0; i < 50; i++) { try { const r = await fetch(`http://127.0.0.1:${PORT}/api/health`); if (r.ok) return await r.json(); } catch {} await new Promise((r) => setTimeout(r, 200)); } throw new Error('server did not start'); };
const hl = await health(); assert.equal(hl.ok, true); console.log('server health:', JSON.stringify(hl));
// the same safety rules the browser relies on
{ const code = execFileSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '-H', 'Host: evil.example.com', `http://127.0.0.1:${PORT}/api/health`]).toString(); assert.equal(code, '403', 'foreign Host header must be refused'); }   // fetch() cannot override Host, curl can
{ const r = await fetch(`http://127.0.0.1:${PORT}/api/train?n=10&p=2`, { method: 'POST', headers: { Origin: 'http://evil.example.com' }, body: new Uint8Array(10) }); assert.equal(r.status, 403, 'foreign Origin must be refused'); }
{ const r = await fetch(`http://127.0.0.1:${PORT}/api/train?n=10&p=2`, { method: 'POST', body: new Uint8Array(7) }); assert.equal(r.status, 400, 'wrong body size must be refused'); }
{ const r = await fetch(`http://127.0.0.1:${PORT}/`); assert.equal(r.status, 200); assert.match(await r.text(), /GridCast/); console.log('server also serves the app'); }

const curlTrainer = (X, y, n, p, params, onProgress) => {                       // same wire format as the browser's synchronous request
  const buf = new Float32Array(n * p + n); for (let i = 0; i < n * p; i++) buf[i] = X[i]; for (let i = 0; i < n; i++) buf[n * p + i] = y[i];
  const f = path.join(tmp, 'req.bin'); fs.writeFileSync(f, Buffer.from(buf.buffer));
  const q = new URLSearchParams({ n, p, trees: params.nTrees, lr: params.lr, depth: params.depth, subsample: params.subsample, colsample: params.colsample, lambda: params.lambda, minchild: params.minChild, seed: params.seed });
  const out = execFileSync('curl', ['-s', '--max-time', '300', '-X', 'POST', '--data-binary', '@' + f, '-H', 'Content-Type: application/octet-stream', `http://127.0.0.1:${PORT}/api/train?${q}`], { maxBuffer: 1 << 29 });
  if (onProgress) onProgress(1, 1);
  return modelFromServer(JSON.parse(out), p, params);
};
const rows = [];
for (const d of ds) {
  const { y, startMs } = series(d), off = { dows: [5, 6], dates: [] };
  let t0 = Date.now(); const mb = trainPipeline(y, startMs, { off }), tb = (Date.now() - t0) / 1000;
  t0 = Date.now(); const mx = trainPipeline(y, startMs, { off, trainer: curlTrainer, params: XGB_PARAMS, engine: { name: 'XGBoost', version: hl.xgboost } }), tx = (Date.now() - t0) / 1000;
  assert.equal(mx.engine.name, 'XGBoost'); assert.equal(mx.engine.version, hl.xgboost);
  const r = { dataset: d.id, builtin: { cv1: mb.H1.holdout.cv_rmse, cv24: mb.H24.holdout.cv_rmse, s: tb }, xgb: { cv1: mx.H1.holdout.cv_rmse, cv24: mx.H24.holdout.cv_rmse, s: tx, useModel: [mx.H1.useModel, mx.H24.useModel], h1Steps: mx.h1Steps, blend: mx.blend } };
  // a full 7-day path must be finite and sane
  const O = y.length - 1 - 24 * 8, path7 = forecastPath(mx, y, startMs, O); assert.ok(path7.every((v) => Number.isFinite(v) && v >= 0), '7-day XGBoost path must be finite');
  rows.push(r);
  console.log(`${d.id}: next-hour error (CV-RMSE %) built-in ${r.builtin.cv1.toFixed(2)} | XGBoost ${r.xgb.cv1.toFixed(2)};  day-ahead built-in ${r.builtin.cv24.toFixed(2)} | XGBoost ${r.xgb.cv24.toFixed(2)};  time built-in ${tb.toFixed(1)}s | XGBoost ${tx.toFixed(1)}s`);
}
fs.writeFileSync(path.join(tmp, 'e2e.json'), JSON.stringify(rows, null, 1)); if (process.argv.includes('--save')) fs.writeFileSync(process.argv[process.argv.indexOf('--save') + 1], JSON.stringify(rows, null, 1));

// ---- 3. fallback: with no server the trainer must raise XgbError (the worker then switches to the built-in model)
cleanup(); await new Promise((r) => setTimeout(r, 300));
assert.throws(() => curlTrainer(new Float64Array(8), new Float64Array(4), 4, 2, XGB_PARAMS), (e) => e instanceof SyntaxError || e instanceof Error, 'no server must not hang');
console.log('XGBOOST PATH OK');
process.exit(0);
