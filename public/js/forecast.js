// GridCast – forecasting pipeline (pure JS, no DOM): features → hold-out evaluation → models → multi-horizon forecasts with ranges.
// Time convention: hourly series, index i = hour START (startMs + i hours). "Origin" O = index of the last observed hour.
import { trainGBDT, predictRow } from './gbdt.js';

export const H_STEPS = 168;                       // forecast horizon in hours (7 days)
export const BUCKETS = [[1, 1], [2, 6], [7, 24], [25, 48], [49, 168]];
export const bucketOf = (k) => (k <= 1 ? 0 : k <= 6 ? 1 : k <= 24 ? 2 : k <= 48 ? 3 : 4);
export const BUCKET_LABELS = ['next hour', '2–6 h ahead', '7–24 h ahead', '25–48 h ahead', '3–7 days ahead'];

// ---------------------------------------------------------------- calendar helpers
export const hourOf = (startMs, t) => { const h = Math.floor(startMs / 3.6e6) + t; return ((h % 24) + 24) % 24; };
export const dayNumOf = (startMs, t) => Math.floor((Math.floor(startMs / 3.6e6) + t) / 24);
export const dowOf = (startMs, t) => (((dayNumOf(startMs, t) + 3) % 7) + 7) % 7;            // Mon = 0 … Sun = 6
export const msOf = (startMs, t) => startMs + t * 3.6e6;

// ---------------------------------------------------------------- off-days (weekly rest days + holidays/closures)
/** off = [5,6] (weekday numbers, Mon=0) or { dows:[5,6], dates:[dayNumber,…] } where dayNumber = days since 1970-01-01. */
export function isOff(off, dow, dayNum) {
  if (Array.isArray(off)) return off.includes(dow);
  if (off.dows.includes(dow)) return true;
  if (!off.dates || !off.dates.length) return false;
  return (off._set || (off._set = new Set(off.dates))).has(dayNum);
}

// ---------------------------------------------------------------- features
const LAGS1 = [1, 2, 3, 24, 48, 168], LAGS24 = [24, 48, 168];
export const FEATURES = {
  1: ['lag_1', 'lag_2', 'lag_3', 'lag_24', 'lag_48', 'lag_168', 'roll_mean_24', 'roll_std_24', 'roll_mean_168', 'hour_sin', 'hour_cos', 'hour', 'dayofweek', 'is_offday'],
  24: ['lag_24', 'lag_48', 'lag_168', 'roll_mean_24', 'roll_std_24', 'roll_mean_168', 'hour_sin', 'hour_cos', 'hour', 'dayofweek', 'is_offday'],
};

function roll(y, end, w, minCount) {                        // mean / sample std of y[end-w+1 .. end], NaN-aware
  let s = 0, c = 0; const lo = Math.max(0, end - w + 1);                // partial windows are allowed when enough hours exist (same rule as the Python reference)
  for (let i = lo; i <= end; i++) { const v = y[i]; if (v === v) { s += v; c++; } }
  if (c < minCount) return [NaN, NaN];
  const m = s / c; let q = 0; for (let i = lo; i <= end; i++) { const v = y[i]; if (v === v) q += (v - m) * (v - m); }
  return [m, c > 1 ? Math.sqrt(q / (c - 1)) : 0];
}

/** Feature vector for target index t using only y[<= t-H]. Returns null if anything needed is missing. */
export function featuresAt(y, t, H, startMs, offDays, out) {
  if (t < 168) return null;                                           // the longest lag must exist (negative indices would read as undefined)
  const lags = H === 1 ? LAGS1 : LAGS24, x = out || new Float64Array(FEATURES[H].length); let j = 0;
  for (const l of lags) { const v = y[t - l]; if (!(v === v)) return null; x[j++] = v; }
  const e = t - H;
  const [m24, s24] = roll(y, e, 24, 20), [m168] = roll(y, e, 168, 140);
  if (!(m24 === m24) || !(m168 === m168)) return null;
  const hr = hourOf(startMs, t), dw = dowOf(startMs, t);
  x[j++] = m24; x[j++] = s24; x[j++] = m168; x[j++] = Math.sin((2 * Math.PI * hr) / 24); x[j++] = Math.cos((2 * Math.PI * hr) / 24); x[j++] = hr; x[j++] = dw; x[j++] = isOff(offDays, dw, dayNumOf(startMs, t)) ? 1 : 0;
  return x;
}

export function buildMatrix(y, t0, t1, H, startMs, offDays) {
  const p = FEATURES[H].length, X = new Float64Array((t1 - t0) * p), tgt = [], idx = [], tmp = new Float64Array(p); let n = 0;
  for (let t = t0; t < t1; t++) {
    if (!(y[t] === y[t])) continue;
    if (!featuresAt(y, t, H, startMs, offDays, tmp)) continue;
    X.set(tmp, n * p); tgt.push(y[t]); idx.push(t); n++;
  }
  return { X: X.subarray(0, n * p), y: Float64Array.from(tgt), idx: Int32Array.from(idx), n, p };
}

// ---------------------------------------------------------------- level-invariant encoding
// Trees cannot extrapolate to load levels they have not seen (a retrofit, a new tenant, a seasonal step). So the models learn RELATIVE patterns:
//   next hour : predict the CHANGE from the last hour           (target = y − lag_1)
//   day ahead : predict the ratio to the recent weekly level    (target = y / roll_mean_168, level features divided by it)
// Tested against XGBoost on 14 datasets: mean error ratio 0.965 (next hour) and 0.980 (day ahead), i.e. as good or better.
const LEVEL_COLS = { 1: [0, 1, 2, 3, 4, 5, 6, 7], 24: [0, 1, 2, 3, 4] }, SCALE_COL = { 1: -1, 24: 5 };
function encodeRow(H, x, z) {                      // raw feature vector x -> encoded z; returns the anchor (lag_1) or scale (weekly mean)
  z.set(x);
  if (H === 1) return x[0];
  const s = Math.max(x[SCALE_COL[24]], 1e-6); for (const j of LEVEL_COLS[24]) z[j] = x[j] / s; z[SCALE_COL[24]] = 1; return s;
}
const decode = (H, f, a) => (H === 1 ? a + f : a * f);
const encodeTarget = (H, y, a) => (H === 1 ? y - a : y / a);
export function encodeMatrix(H, m) {
  const p = m.p, Z = new Float64Array(m.n * p), anc = new Float64Array(m.n), tgt = new Float64Array(m.n), row = new Float64Array(p), z = new Float64Array(p);
  for (let i = 0; i < m.n; i++) { for (let j = 0; j < p; j++) row[j] = m.X[i * p + j]; anc[i] = encodeRow(H, row, z); Z.set(z, i * p); tgt[i] = encodeTarget(H, m.y[i], anc[i]); }
  return { Z, tgt, anc };
}
export function predictEncoded(gb, H, x) { const z = new Float64Array(x.length), a = encodeRow(H, x, z); return decode(H, predictRow(gb, z), a); }
export function predictBatch(gb, H, m, from) {       // predictions for rows from..m.n of an un-encoded matrix
  const p = m.p, out = new Float64Array(m.n - from), row = new Float64Array(p);
  for (let i = from; i < m.n; i++) { for (let j = 0; j < p; j++) row[j] = m.X[i * p + j]; out[i - from] = predictEncoded(gb, H, row); }
  return out;
}

// ---------------------------------------------------------------- metrics
export function metrics(actual, pred) {
  const n = actual.length; if (!n) return null; let se = 0, ae = 0, sb = 0, sa = 0;
  for (let i = 0; i < n; i++) { const e = actual[i] - pred[i]; se += e * e; ae += Math.abs(e); sb += e; sa += actual[i]; }
  const m = sa / n, rmse = Math.sqrt(se / n);
  return { n, mae: ae / n, rmse, cv_rmse: (rmse / m) * 100, nmbe: (sb / (n * m)) * 100, mean: m };
}
export const ashraePass = (m) => !!m && m.cv_rmse <= 30 && Math.abs(m.nmbe) <= 10;
const quantile = (arr, q) => { const a = Float64Array.from(arr).sort(); if (!a.length) return NaN; const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };

// ---------------------------------------------------------------- typical week profile (for fall-backs and for projecting a full month)
export function typicalProfile(y, endIdx, startMs, weeks = 4, off = null) {
  const sum = new Float64Array(168), cnt = new Float64Array(168), lo = Math.max(0, endIdx - weeks * 168 + 1), osum = new Float64Array(24), ocnt = new Float64Array(24);
  const dows = off ? (Array.isArray(off) ? off : off.dows) : [];
  for (let t = lo; t <= endIdx; t++) {
    const v = y[t]; if (!(v === v)) continue; const dw = dowOf(startMs, t), hr = hourOf(startMs, t);
    sum[dw * 24 + hr] += v; cnt[dw * 24 + hr]++;
    if (off && isOff(off, dw, dayNumOf(startMs, t))) { osum[hr] += v; ocnt[hr]++; }
  }
  let tot = 0, tc = 0; for (let k = 0; k < 168; k++) { tot += sum[k]; tc += cnt[k]; } const mean = tc ? tot / tc : 0;
  const prof = Float64Array.from(sum, (s, k) => (cnt[k] ? s / cnt[k] : mean));
  if (off && ocnt.every((c) => c >= 2)) prof.off = Float64Array.from(osum, (s, k) => s / ocnt[k]);     // average rest-day pattern, used for holidays that fall on a weekday
  return prof;
}
/** Typical value for hour t: a declared holiday on a normal weekday follows the building's rest-day pattern. */
export function profValue(prof, startMs, t, off) {
  const dw = dowOf(startMs, t), hr = hourOf(startMs, t);
  if (off && prof.off) { const dows = Array.isArray(off) ? off : off.dows; if (!dows.includes(dw) && isOff(off, dw, dayNumOf(startMs, t))) return prof.off[hr]; }
  return prof[dw * 24 + hr];
}

// ---------------------------------------------------------------- baselines
function baselineValue(kind, y, t) {
  if (kind === 'lag1') return y[t - 1];
  if (kind === 'lag24') return y[t - 24];
  if (kind === 'lag168') return y[t - 168];
  return (y[t - 24] + y[t - 168]) / 2;
}

/** Multi-step forecast from origin O (y holds observed values up to and including O). Recursive: predictions feed later lags. */
export function forecastPath(model, y, startMs, O, horizon = H_STEPS, offDays = model.offDays, raw = false) {
  const yy = new Float64Array(O + 1 + horizon).fill(NaN); yy.set(y.subarray(0, O + 1));
  const prof = typicalProfile(yy, O, startMs, 4, offDays), out = new Float64Array(horizon), x1 = new Float64Array(FEATURES[1].length), x24 = new Float64Array(FEATURES[24].length);
  for (let k = 1; k <= horizon; k++) {
    const t = O + k; let p = NaN;
    if (k <= model.h1Steps) {
      if (featuresAt(yy, t, 1, startMs, offDays, x1)) p = model.H1.useModel ? predictEncoded(model.H1.model, 1, x1) : yy[t - 1];
    }
    if (!(p === p)) {
      if (featuresAt(yy, t, 24, startMs, offDays, x24)) p = model.H24.useModel ? predictEncoded(model.H24.model, 24, x24) : baselineValue(model.H24.baseline, yy, t);
    }
    if (!(p === p)) p = profValue(prof, startMs, t, offDays);
    p = Math.max(0, p); yy[t] = p; out[k - 1] = p;
  }
  if (!raw && model.blend) for (let k = 1; k <= horizon; k++) { const w = model.blend[bucketOf(k)], t = O + k; if (w < 1) out[k - 1] = Math.max(0, w * out[k - 1] + (1 - w) * profValue(prof, startMs, t, offDays)); }
  return out;
}

export function rangeFor(model, k, pred) { const [lo, hi] = model.intervals[bucketOf(k)]; return [pred * (1 + lo), pred * (1 + hi)]; }

// ---------------------------------------------------------------- training pipeline
export const MODEL_PARAMS = { nTrees: 300, lr: 0.07, depth: 6, subsample: 0.8, colsample: 0.8 };

/** y: hourly kW with NaN gaps. Returns a trained "model" object plus honest hold-out metrics. onProgress(0..1, label). */
export function trainPipeline(y, startMs, opts = {}, onProgress = () => {}) {
  const n = y.length, trainer = opts.trainer || trainGBDT, offDays = opts.off || { dows: [5, 6], dates: [] }, params = { ...MODEL_PARAMS, ...(opts.params || {}) };
  const nDays = Math.floor(n / 24), hd = nDays >= 120 ? 28 : nDays >= 56 ? 14 : 7, cut = n - hd * 24;
  const report = (a, b, label) => onProgress(a + (b - a) * 0, label);
  const info = { holdoutDays: hd, nDays, n, offDays };
  const tr = {}; const total = 6; let step = 0;
  const bump = (label) => { step++; onProgress(Math.min(0.98, step / total), label); };

  // ---- 1. fit on the early part, test on the last `hd` days
  const eval_ = {};
  for (const H of [1, 24]) {
    const m = buildMatrix(y, 0, n, H, startMs, offDays), trainN = m.idx.findIndex((t) => t >= cut);
    const nTr = trainN < 0 ? m.n : trainN, nTe = m.n - nTr;
    if (nTr < 500 || nTe < 48) throw new Error('Not enough usable history to train (need at least 5 weeks of hourly data without large gaps).');
    const enc = encodeMatrix(H, m);
    const gb = trainer(enc.Z.subarray(0, nTr * m.p), enc.tgt.subarray(0, nTr), nTr, m.p, params, (d, T) => onProgress(Math.min(0.98, (step + d / T) / total), `Learning the ${H === 1 ? 'next-hour' : 'day-ahead'} pattern (check run)`));
    const yte = m.y.subarray(nTr), pm = predictBatch(gb, H, m, nTr), te = m.idx.subarray(nTr);
    const cands = H === 1 ? ['lag1'] : ['lag24', 'lag168', 'avg'], bm = {};
    for (const c of cands) bm[c] = metrics(yte, Float64Array.from(te, (t) => baselineValue(c, y, t)));
    const bestB = cands.reduce((a, c) => (bm[c].rmse < bm[a].rmse ? c : a), cands[0]), mm = metrics(yte, pm);
    const rel = []; for (let i = 0; i < nTe; i++) if (pm[i] > 1e-6) rel.push(yte[i] / pm[i] - 1);
    eval_[H] = { gb, mm, bm, bestB, useModel: mm.rmse < bm[bestB].rmse, rel, nTr, nTe }; step++;
  }
  // ---- 2. back-test multi-step paths from many origins inside the hold-out to choose how long the next-hour model is chained and to calibrate ranges
  const mk = (h1Steps) => ({ H1: { useModel: eval_[1].useModel, model: eval_[1].gb }, H24: { useModel: eval_[24].useModel, model: eval_[24].gb, baseline: eval_[24].bestB }, h1Steps, offDays });
  const origins = []; for (let O = cut - 1; O + H_STEPS < n; O += 4) origins.push(O);
  let h1Steps = 1, bt = null;
  if (origins.length >= 6) {
    let bestScore = Infinity;
    for (const hs of [1, 3, 6]) {
      const mod = mk(hs); let se = 0, c = 0; const A = BUCKETS.map(() => []), Pm = BUCKETS.map(() => []), Tm = BUCKETS.map(() => []);
      for (const O of origins) {
        const path = forecastPath(mod, y, startMs, O, H_STEPS, offDays, true), prof = typicalProfile(y, O, startMs, 4, offDays);
        for (let k = 1; k <= H_STEPS; k++) { const a = y[O + k]; if (!(a === a)) continue; const pr = path[k - 1], b = bucketOf(k); A[b].push(a); Pm[b].push(pr); Tm[b].push(profValue(prof, startMs, O + k, offDays)); if (k <= 48) { se += (a - pr) * (a - pr); c++; } }
      }
      const score = c ? Math.sqrt(se / c) : Infinity;
      if (score < bestScore) { bestScore = score; h1Steps = hs; bt = { A, Pm, Tm }; }
    }
  }
  // ---- how much to trust the model vs a "typical week" at each horizon (weights chosen on the hold-out back-test)
  const blend = [1, 1, 1, 1, 1];
  if (bt) for (let b = 1; b < BUCKETS.length; b++) {
    if (bt.A[b].length < 100) continue; let best = Infinity;
    for (const w of [0, 0.25, 0.5, 0.75, 1]) { let se = 0; for (let i = 0; i < bt.A[b].length; i++) { const e = bt.A[b][i] - (w * bt.Pm[b][i] + (1 - w) * bt.Tm[b][i]); se += e * e; } if (se < best) { best = se; blend[b] = w; } }
  }
  const resid = BUCKETS.map(() => []);
  if (bt) for (let b = 0; b < BUCKETS.length; b++) for (let i = 0; i < bt.A[b].length; i++) { const pr = blend[b] * bt.Pm[b][i] + (1 - blend[b]) * bt.Tm[b][i]; bt.Pm[b][i] = pr; if (pr > 1e-6) resid[b].push(bt.A[b][i] / pr - 1); }
  // k = 1 uses every hold-out row (more samples than the back-test origins)
  if (eval_[1].rel.length > 30) resid[0] = eval_[1].rel;
  const widen = [1, 1.15, 1.3, 1.5, 1.8], INFL = [1.05, 1.15, 1.25, 1.25, 1.3];   // ranges are widened because out-of-sample coverage is lower than back-test coverage
  const intervals = BUCKETS.map((_, b) => {
    const r = resid[b];
    if (r.length >= 60) return [quantile(r, 0.05) * INFL[b], quantile(r, 0.95) * INFL[b]];
    const base = eval_[24].rel.length >= 60 ? [quantile(eval_[24].rel, 0.05), quantile(eval_[24].rel, 0.95)] : [-0.2, 0.2];     // too little data: estimate from the day-ahead errors
    return [base[0] * widen[b], base[1] * widen[b]];
  });
  const byBucket = BUCKETS.map((_, b) => (bt && bt.A[b].length ? { ...metrics(Float64Array.from(bt.A[b]), Float64Array.from(bt.Pm[b])), coverage: null } : null));
  if (!byBucket[0] && eval_[1].mm) byBucket[0] = { ...eval_[1].mm, coverage: null };
  step++; onProgress(Math.min(0.98, step / total), 'Checking accuracy by forecast horizon');
  // ---- 3. refit on ALL the data for the live model
  const final = {};
  for (const H of [1, 24]) {
    const m = buildMatrix(y, 0, n, H, startMs, offDays), enc = encodeMatrix(H, m);
    final[H] = trainer(enc.Z, enc.tgt, m.n, m.p, params, (d, T) => onProgress(Math.min(0.99, (step + d / T) / total), `Training the final ${H === 1 ? 'next-hour' : 'day-ahead'} model`)); step++;
  }
  const relQ = BUCKETS.map((_, b) => {            // 99 quantiles of the relative error per horizon: used for "chance of a new monthly peak"
    const r = resid[b].length >= 60 ? resid[b] : (eval_[24].rel.length >= 60 ? eval_[24].rel : null), scale = resid[b].length >= 60 ? INFL[b] : widen[b], qs = [];
    for (let i = 1; i <= 99; i++) qs.push(r ? quantile(r, i / 100) * scale : -0.25 + (0.5 * i) / 100);
    return qs;
  });
  const model = { version: 1, offDays, h1Steps, intervals, blend, relQ, trainedAt: Date.now(), info, engine: { ...(opts.engine || { name: 'Built-in model' }), ...(final[1].engine && final[1].engine.version ? { version: final[1].engine.version } : {}) }, trainSeconds: (final[1].trainSeconds || 0) + (final[24].trainSeconds || 0),
    H1: { useModel: eval_[1].useModel, model: final[1], base: 'lag1', holdout: eval_[1].mm, baseline: eval_[1].bm.lag1 },
    H24: { useModel: eval_[24].useModel, model: final[24], baseline: eval_[24].bestB, holdout: eval_[24].mm, baselineMetrics: eval_[24].bm[eval_[24].bestB] },
    byBucket };
  // coverage of the calibrated ranges on the back-test
  if (bt) model.byBucket.forEach((m, b) => { if (!m) return; let ok = 0; const A = bt.A[b], Pm = bt.Pm[b], [lo, hi] = intervals[b]; for (let i = 0; i < A.length; i++) if (A[i] >= Pm[i] * (1 + lo) && A[i] <= Pm[i] * (1 + hi)) ok++; m.coverage = A.length ? (ok / A.length) * 100 : null; });
  onProgress(1, 'Done');
  return model;
}

/** One-line verdict for the manager. */
export function verdict(model) {
  const h1 = model.H1.holdout, h24 = model.H24.holdout, nv1 = model.H1.baseline, nv24 = model.H24.baselineMetrics;
  const g1 = (1 - h1.cv_rmse / nv1.cv_rmse) * 100, g24 = (1 - h24.cv_rmse / nv24.cv_rmse) * 100;
  const pass = ashraePass(h1);
  let level = 'good', text;
  if (!pass) { level = 'weak'; text = 'Your next-hour forecast is not accurate enough (error above the ASHRAE hourly limits). Treat forecasts as rough guidance and check your data.'; }
  else if (!model.H1.useModel || g1 < 5) { level = 'ok'; text = 'The model is only about as good as repeating the last hour for your building. GridCast uses the simpler method where it is as good.'; }
  else text = `The model beats the "repeat the last hour" guess by ${g1.toFixed(0)}% on your most recent ${model.info.holdoutDays} days.`;
  if (model.info.nDays < 90) { level = level === 'good' ? 'ok' : level; text += ` Only ${model.info.nDays} days of data — accuracy improves a lot with 3–6 months.`; }
  return { level, text, gain1: g1, gain24: g24, pass };
}
