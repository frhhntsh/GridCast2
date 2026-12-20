// Background trainer: keeps the page responsive while the model learns the building's pattern (a few seconds).
// Uses XGBoost through the local GridCast server when it is running; otherwise the built-in model (and says so).
import { trainPipeline } from './forecast.js';
import { xgbHealth, makeXgbTrainer, XGB_PARAMS, XgbError } from './xgb_client.js';
self.onmessage = (e) => {
  const { id, y, startMs, off, engine = 'auto' } = e.data;
  const progress = (p, label) => self.postMessage({ id, type: 'progress', p, label });
  try {
    let model = null, why = '';
    const hl = engine === 'builtin' ? null : xgbHealth();
    if (hl && hl.ok) {
      try { model = trainPipeline(y, startMs, { off, trainer: makeXgbTrainer(), params: XGB_PARAMS, engine: { name: 'XGBoost', version: hl.xgboost } }, progress); }
      catch (err) { if (!(err instanceof XgbError)) throw err; why = err.message; model = null; }
    } else why = engine === 'builtin' ? 'Built-in model chosen.' : hl ? 'XGBoost is not installed for the GridCast server.' : 'The GridCast server is not running.';
    if (!model) model = trainPipeline(y, startMs, { off, engine: { name: 'Built-in backup model', note: why } }, progress);
    self.postMessage({ id, type: 'done', model });
  } catch (err) { self.postMessage({ id, type: 'error', message: String((err && err.message) || err) }); }
};
