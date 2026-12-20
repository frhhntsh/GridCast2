// GridCast – gradient-boosted regression trees in plain JavaScript (histogram split finding, squared loss).
// Same family of model as XGBoost / LightGBM; small enough to train in the browser (in a Web Worker) on one building's meter data.
// Pure functions, no DOM: used by the app's worker and by the Node tests that compare it with XGBoost.

export function mulberry32(a) {
  return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const DEFAULTS = { nTrees: 300, lr: 0.07, depth: 6, lambda: 1, minChild: 5, subsample: 0.8, colsample: 0.8, bins: 64, seed: 42, minGain: 1e-9 };

/** Quantile bin edges per feature + the binned matrix (Uint8). X is row-major n×p. */
export function fitBins(X, n, p, maxBins) {
  const edges = [], bins = new Uint8Array(n * p);
  const step = Math.max(1, Math.floor(n / 20000));
  for (let f = 0; f < p; f++) {
    const vals = [];
    for (let i = 0; i < n; i += step) vals.push(X[i * p + f]);
    vals.sort((a, b) => a - b);
    const cuts = [];
    for (let q = 1; q < maxBins; q++) {
      const v = vals[Math.min(vals.length - 1, Math.floor((q * vals.length) / maxBins))];
      if (!cuts.length || v > cuts[cuts.length - 1]) cuts.push(v);
    }
    // drop a trailing cut equal to the maximum (it would create an empty last bin)
    while (cuts.length && cuts[cuts.length - 1] >= vals[vals.length - 1]) cuts.pop();
    edges.push(Float64Array.from(cuts));
    const m = cuts.length;
    for (let i = 0; i < n; i++) {
      const v = X[i * p + f]; let lo = 0, hi = m;                 // smallest j with v <= cuts[j]; m if none
      while (lo < hi) { const mid = (lo + hi) >> 1; if (v <= cuts[mid]) hi = mid; else lo = mid + 1; }
      bins[i * p + f] = lo;
    }
  }
  return { edges, bins };
}

function buildTree(bins, g, rows, cols, p, B, edges, P) {
  const feat = [], binThr = [], thr = [], left = [], right = [], val = [];
  const newNode = () => { feat.push(-1); binThr.push(0); thr.push(0); left.push(-1); right.push(-1); val.push(0); return feat.length - 1; };
  const root = newNode();
  const m = rows.length, rowNode = new Int32Array(m);              // compact index of the row's node in the current level (-1 = finished)
  let level = [root];
  for (let depth = 0; depth <= P.depth && level.length; depth++) {
    const K = level.length, size = K * p * B;
    const hs = new Float64Array(size), hc = new Float64Array(size);
    for (let r = 0; r < m; r++) {
      const k = rowNode[r]; if (k < 0) continue;
      const i = rows[r], gi = g[i], base = k * p;
      for (let c = 0; c < cols.length; c++) { const f = cols[c], idx = (base + f) * B + bins[i * p + f]; hs[idx] += gi; hc[idx] += 1; }
    }
    const next = [], nextIndex = new Int32Array(K * 2).fill(-1), splitFeat = new Int16Array(K).fill(-1), splitBin = new Int16Array(K);
    for (let k = 0; k < K; k++) {
      const node = level[k];
      const f0 = cols[0], o0 = (k * p + f0) * B; let G = 0, H = 0;
      for (let b = 0; b < B; b++) { G += hs[o0 + b]; H += hc[o0 + b]; }
      val[node] = H > 0 ? (P.lr * G) / (H + P.lambda) : 0;
      if (depth === P.depth || H < 2 * P.minChild) continue;
      const parent = (G * G) / (H + P.lambda); let bestGain = P.minGain, bf = -1, bb = 0;
      for (let c = 0; c < cols.length; c++) {
        const f = cols[c], o = (k * p + f) * B, nb = edges[f].length;     // splits only at bins 0..nb-1
        let gl = 0, hl = 0;
        for (let b = 0; b < nb; b++) {
          gl += hs[o + b]; hl += hc[o + b];
          const hr = H - hl; if (hl < P.minChild || hr < P.minChild) continue;
          const gain = (gl * gl) / (hl + P.lambda) + ((G - gl) * (G - gl)) / (hr + P.lambda) - parent;
          if (gain > bestGain) { bestGain = gain; bf = f; bb = b; }
        }
      }
      if (bf < 0) continue;
      splitFeat[k] = bf; splitBin[k] = bb; feat[node] = bf; binThr[node] = bb; thr[node] = edges[bf][bb];
      const l = newNode(), r = newNode(); left[node] = l; right[node] = r; nextIndex[2 * k] = next.length; next.push(l); nextIndex[2 * k + 1] = next.length; next.push(r);
    }
    for (let r = 0; r < m; r++) {
      const k = rowNode[r]; if (k < 0) continue;
      const f = splitFeat[k];
      if (f < 0) { rowNode[r] = -1; continue; }
      rowNode[r] = nextIndex[2 * k + (bins[rows[r] * p + f] <= splitBin[k] ? 0 : 1)];
    }
    level = next;
  }
  return { feat: Int16Array.from(feat), binThr: Int16Array.from(binThr), thr: Float64Array.from(thr), left: Int32Array.from(left), right: Int32Array.from(right), val: Float64Array.from(val) };
}

/** X: Float32/64Array row-major (n×p), y: target. onProgress(done, total) is called every few trees. */
export function trainGBDT(X, y, n, p, opts = {}, onProgress) {
  const P = { ...DEFAULTS, ...opts }, rnd = mulberry32(P.seed);
  const { edges, bins } = fitBins(X, n, p, P.bins);
  const B = Math.max(2, ...edges.map((e) => e.length + 1));
  let base = 0; for (let i = 0; i < n; i++) base += y[i]; base /= n;
  const pred = new Float64Array(n).fill(base), g = new Float64Array(n), trees = [];
  for (let t = 0; t < P.nTrees; t++) {
    for (let i = 0; i < n; i++) g[i] = y[i] - pred[i];
    const rows = []; for (let i = 0; i < n; i++) if (P.subsample >= 1 || rnd() < P.subsample) rows.push(i);
    let cols = []; for (let f = 0; f < p; f++) if (P.colsample >= 1 || rnd() < P.colsample) cols.push(f); if (!cols.length) cols = [Math.floor(rnd() * p)];
    const tree = buildTree(bins, g, Int32Array.from(rows), cols, p, B, edges, P);
    for (let i = 0; i < n; i++) { let nd = 0; while (tree.feat[nd] >= 0) nd = bins[i * p + tree.feat[nd]] <= tree.binThr[nd] ? tree.left[nd] : tree.right[nd]; pred[i] += tree.val[nd]; }
    trees.push({ feat: tree.feat, thr: tree.thr, left: tree.left, right: tree.right, val: tree.val });
    if (onProgress && (t % 10 === 9 || t === P.nTrees - 1)) onProgress(t + 1, P.nTrees);
  }
  return { base, trees, p, params: P };
}

export function predictRow(model, x, off = 0) {
  let s = model.base;
  if (model.f32) {      // trees trained by XGBoost: it compares float32 values, so do the same (thresholds are already float32)
    for (const t of model.trees) { let nd = 0; while (t.feat[nd] >= 0) nd = Math.fround(x[off + t.feat[nd]]) <= t.thr[nd] ? t.left[nd] : t.right[nd]; s += t.val[nd]; }
    return s;
  }
  for (const t of model.trees) { let nd = 0; while (t.feat[nd] >= 0) nd = x[off + t.feat[nd]] <= t.thr[nd] ? t.left[nd] : t.right[nd]; s += t.val[nd]; }
  return s;
}
export function predictMatrix(model, X, n) { const out = new Float64Array(n), p = model.p; for (let i = 0; i < n; i++) out[i] = predictRow(model, X, i * p); return out; }

/** Gain-based importance, normalised to 1 — needs the training gains, so we approximate with split counts weighted by node coverage = use usage frequency. */
export function featureUsage(model) {
  const u = new Float64Array(model.p); let tot = 0;
  for (const t of model.trees) for (let i = 0; i < t.feat.length; i++) if (t.feat[i] >= 0) { u[t.feat[i]] += 1; tot += 1; }
  return Array.from(u, (v) => (tot ? v / tot : 0));
}
