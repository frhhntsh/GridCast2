// Test helper: lets the Node test scripts train through the real XGBoost server (same wire format as the browser's worker).
//   const x = await startXgb();  trainPipeline(y, startMs, { trainer: x.trainer, params: x.params, engine: x.engine }, ...);  x.stop();
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { modelFromServer, XGB_PARAMS } from '../public/js/xgb_client.js';
export async function startXgb(port = 8795) {
  const root = new URL('..', import.meta.url).pathname, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gcx-'));
  const srv = spawn('python3', [root + 'server/gridcast_server.py', '--port', String(port)], { stdio: 'ignore' });
  let hl = null; for (let i = 0; i < 60 && !hl; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/api/health`); if (r.ok) hl = await r.json(); } catch {} if (!hl) await new Promise((r) => setTimeout(r, 200)); }
  if (!hl || !hl.ok) { srv.kill(); throw new Error('XGBoost server did not start'); }
  const trainer = (X, y, n, p, params, onProgress) => {
    const buf = new Float32Array(n * p + n); for (let i = 0; i < n * p; i++) buf[i] = X[i]; for (let i = 0; i < n; i++) buf[n * p + i] = y[i];
    const f = path.join(tmp, 'req.bin'); fs.writeFileSync(f, Buffer.from(buf.buffer));
    const q = new URLSearchParams({ n, p, trees: params.nTrees, lr: params.lr, depth: params.depth, subsample: params.subsample, colsample: params.colsample, lambda: params.lambda, minchild: params.minChild, seed: params.seed });
    const out = execFileSync('curl', ['-s', '--max-time', '300', '-X', 'POST', '--data-binary', '@' + f, '-H', 'Content-Type: application/octet-stream', `http://127.0.0.1:${port}/api/train?${q}`], { maxBuffer: 1 << 29 });
    if (onProgress) onProgress(1, 1); return modelFromServer(JSON.parse(out), p, params);
  };
  return { trainer, params: XGB_PARAMS, engine: { name: 'XGBoost', version: hl.xgboost }, stop: () => srv.kill() };
}
