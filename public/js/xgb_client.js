// GridCast – talks to the local GridCast server (server/gridcast_server.py), which trains XGBoost.
// Used from the training Web Worker. Requests are synchronous on purpose: that keeps trainPipeline() a plain function
// (the same code path as the built-in model) and the worker, not the page, is what waits.
// The server sends back the trained trees in this app's own tree format, so predictions (including the 168-step recursive
// forecast) are computed here in the browser with predictRow() — no network call per forecast hour.

/** XGBoost settings for the app = the settings of the research benchmark (validation/validate_building.py). */
export const XGB_PARAMS = { nTrees: 600, lr: 0.05, depth: 6, subsample: 0.8, colsample: 0.8, lambda: 1, minChild: 1, seed: 42 };

/** The server could not train (not running, XGBoost missing, bad reply). The app then uses its built-in backup model. */
export class XgbError extends Error {}

const api = (path) => new URL('../api/' + path, import.meta.url).href;
const hasXHR = () => typeof XMLHttpRequest !== 'undefined';

/** Ask the server whether XGBoost is ready. Returns { ok, xgboost } or null when no server answers. */
export function xgbHealth(timeoutMs = 1500) {
  if (!hasXHR()) return null;
  try {
    const x = new XMLHttpRequest(); x.open('GET', api('health'), false); x.timeout = timeoutMs; x.send();
    if (x.status !== 200) return null;
    const j = JSON.parse(x.responseText); return j && typeof j === 'object' ? j : null;
  } catch { return null; }
}

/** Convert the server's reply into a model object that predictRow() understands. */
export function modelFromServer(j, p, params) {
  if (!j || !Array.isArray(j.trees) || typeof j.base !== 'number') throw new XgbError('The server sent an unreadable model.');
  const trees = j.trees.map((t) => ({
    feat: Int32Array.from(t.feat), thr: Float64Array.from(t.thr, Math.fround),     // thresholds are float32 values: compare like XGBoost does
    left: Int32Array.from(t.left), right: Int32Array.from(t.right), val: Float64Array.from(t.val),
  }));
  return { base: j.base, trees, p, f32: true, params, engine: j.engine || { name: 'XGBoost' }, trainSeconds: j.trainSeconds };
}

/** Returns a function with the same signature as trainGBDT: (X, y, n, p, params, onProgress) -> model. */
export function makeXgbTrainer() {
  return function trainXGB(X, y, n, p, params, onProgress) {
    if (!hasXHR()) throw new XgbError('No network access from this worker.');
    const buf = new Float32Array(n * p + n);
    for (let i = 0; i < n * p; i++) buf[i] = X[i];
    for (let i = 0; i < n; i++) buf[n * p + i] = y[i];
    const q = new URLSearchParams({ n: String(n), p: String(p), trees: String(params.nTrees), lr: String(params.lr), depth: String(params.depth),
      subsample: String(params.subsample), colsample: String(params.colsample), lambda: String(params.lambda ?? 1), minchild: String(params.minChild ?? 1), seed: String(params.seed ?? 42) });
    if (onProgress) onProgress(0, 1);
    let x;
    try { x = new XMLHttpRequest(); x.open('POST', api('train') + '?' + q, false); x.timeout = 300000; x.setRequestHeader('Content-Type', 'application/octet-stream'); x.send(buf.buffer); }
    catch (e) { throw new XgbError('The GridCast server stopped answering.'); }
    let j = null; try { j = JSON.parse(x.responseText); } catch { /* handled below */ }
    if (x.status !== 200) throw new XgbError(`The server could not train XGBoost${j && j.error ? ' (' + j.error + ')' : ''}.`);
    const model = modelFromServer(j, p, params);
    if (onProgress) onProgress(1, 1);
    return model;
  };
}
