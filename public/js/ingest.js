// GridCast – turning a building manager's meter export (CSV) into a clean hourly kW series. Pure functions, no DOM.
// Timestamps are treated as local wall-clock time (no time-zone conversion) and stored as "UTC" milliseconds for calendar arithmetic.

const H = 3.6e6;

// ---------------------------------------------------------------- CSV
export function parseCSV(text, maxRows = Infinity) {
  text = text.replace(/^\uFEFF/, '');
  const firstLines = text.split(/\r?\n/, 6).filter(Boolean), cnt = (c) => firstLines.reduce((a, l) => a + (l.split(c).length - 1), 0);
  const delim = [[',', cnt(',')], [';', cnt(';')], ['\t', cnt('\t')]].sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let i = 0; const n = text.length;
  while (i < n && rows.length < maxRows + 1) {
    const row = []; let field = '', q = false;
    for (; i < n; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\n') { i++; break; }
      else if (ch !== '\r') field += ch;
    }
    row.push(field); if (row.length > 1 || row[0].trim() !== '') rows.push(row);
  }
  // exports often start with title / meter-info lines that have fewer columns than the table: skip them
  const freq = new Map(); for (const r of rows.slice(0, 60)) freq.set(r.length, (freq.get(r.length) || 0) + 1);
  const modal = [...freq.entries()].sort((x, y) => y[1] - x[1] || y[0] - x[0])[0]?.[0] || 1; let skipped = 0;
  while (rows.length > 1 && rows[0].length < modal && skipped < 30) { rows.shift(); skipped++; }
  return { delim, rows, skippedLines: skipped };
}

const num = (s) => { if (s == null) return NaN; const t = String(s).trim().replace(/\s/g, ''); if (t === '' || /^(nan|null|na|n\/a|-)$/i.test(t)) return NaN; const v = Number(t.includes(',') && !t.includes('.') ? t.replace(',', '.') : t.replace(/,/g, '')); return Number.isFinite(v) ? v : NaN; };

/** Parse a timestamp string → UTC ms of the naive wall-clock time, or NaN. fmt: 'auto' | 'dmy' | 'mdy'. */
export function parseTimestamp(str, fmt = 'dmy') {
  const s = String(str).trim(); if (!s) return NaN;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(AM|PM)?\s*(?:Z|[+-]\d{2}:?\d{2})?$/i);
  let y, mo, d, hh = 0, mi = 0, ss = 0, ap = null;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0); ap = m[7]; }
  else {
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(AM|PM)?$/i); if (!m) return NaN;
    let a = +m[1], b = +m[2]; y = +m[3]; if (y < 100) y += 2000; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0); ap = m[7];
    if (fmt === 'mdy') { mo = a; d = b; } else { d = a; mo = b; }
  }
  if (ap) { ap = ap.toUpperCase(); if (ap === 'PM' && hh < 12) hh += 12; if (ap === 'AM' && hh === 12) hh = 0; }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 24 || mi > 59) return NaN;
  return Date.UTC(y, mo - 1, d, hh, mi, ss);
}

/** Decide day-first vs month-first. The right reading gives a regular, continuous timeline; the wrong one scatters the rows across months. */
export function detectDateOrder(samples) {
  const score = (fmt) => {
    const t = samples.map((v) => parseTimestamp(v, fmt)).filter(Number.isFinite); if (t.length < 10) return -1;
    let dec = 0; const d = []; for (let i = 1; i < t.length; i++) { if (t[i] < t[i - 1]) dec++; else if (t[i] > t[i - 1]) d.push(t[i] - t[i - 1]); }
    d.sort((x, y) => x - y); const step = d.length ? d[Math.floor(d.length / 2)] : 36e5, span = Math.max(1, Math.abs(t[t.length - 1] - t[0]));
    return Math.min(1, ((t.length - 1) * step) / span) - dec / t.length;
  };
  const a = score('dmy'), b = score('mdy'); return b > a + 1e-9 ? 'mdy' : 'dmy';
}

export function guessColumns(rows) {
  const hasHeader = rows.length > 1 && rows[0].some((c) => c.trim() && Number.isNaN(num(c)) && Number.isNaN(parseTimestamp(c)));
  const header = hasHeader ? rows[0].map((c, i) => c.trim() || `column ${i + 1}`) : rows[0].map((_, i) => `column ${i + 1}`), body = rows.slice(hasHeader ? 1 : 0, 200);
  const frac = (j, f) => body.filter((r) => r[j] !== undefined && f(r[j])).length / Math.max(1, body.length);
  let tCol = -1; for (let j = 0; j < header.length; j++) if (frac(j, (v) => Number.isFinite(parseTimestamp(v, 'dmy')) || Number.isFinite(parseTimestamp(v, 'mdy'))) > 0.9) { tCol = j; break; }
  const numeric = header.map((_, j) => j).filter((j) => j !== tCol && frac(j, (v) => Number.isFinite(num(v))) > 0.8);
  const prefer = numeric.find((j) => /kw|power|load|demand|energy|consum|usage|kwh|total|elec/i.test(header[j])) ?? numeric[0] ?? -1;
  const unit = /kwh|energy/i.test(header[prefer] || '') && !/kw\b/i.test(header[prefer] || '') ? 'kWh' : 'kW';
  return { hasHeader, header, tCol, vCol: prefer, numeric, unit };
}

// ---------------------------------------------------------------- hourly series
/** rows: parsed CSV rows (no header). opts: { tCol, vCol, unit:'kW'|'kWh', stamp:'start'|'end', fmt:'dmy'|'mdy' }.
 *  Returns { startMs, y (hourly kW, NaN = missing), intervalMin, hourMax, stats } or throws an Error with a plain-English message. */
export function buildHourly(rows, opts) {
  const { tCol, vCol, unit = 'kW', stamp = 'start', fmt = 'dmy' } = opts;
  const t = [], v = []; let badTime = 0, badVal = 0;
  for (const r of rows) {
    const ms = parseTimestamp(r[tCol], fmt); if (!Number.isFinite(ms)) { badTime++; continue; }
    const x = num(r[vCol]); if (!Number.isFinite(x)) { badVal++; continue; }
    t.push(ms); v.push(x);
  }
  if (t.length < 48) throw new Error(`Only ${t.length} usable rows were found. Check the timestamp and load columns${badTime > t.length ? ' (most timestamps could not be read — try the other date format)' : ''}.`);
  let sorted = true; for (let i = 1; i < t.length; i++) if (t[i] < t[i - 1]) { sorted = false; break; }
  let ord = t.map((_, i) => i); if (!sorted) ord.sort((a, b) => t[a] - t[b]);
  const T = [], V = []; let dups = 0;
  for (const i of ord) { if (T.length && T[T.length - 1] === t[i]) { V[V.length - 1] = (V[V.length - 1] + v[i]) / 2; dups++; } else { T.push(t[i]); V.push(v[i]); } }
  const diffs = []; for (let i = 1; i < T.length && diffs.length < 5000; i++) { const d = (T[i] - T[i - 1]) / 6e4; if (d > 0 && d <= 24 * 60) diffs.push(d); }
  diffs.sort((a, b) => a - b); const step = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 60;
  if (step > 61) throw new Error(`The readings are ${step >= 1440 ? 'daily' : 'every ' + Math.round(step) + ' minutes'}. GridCast needs hourly data or finer (30-min or 15-min exports from your TNB smart meter work well).`);
  const shift = stamp === 'end' ? Math.min(step, 60) * 6e4 : 0;
  const start = Math.floor((T[0] - shift) / H) * H, N = Math.floor((T[T.length - 1] - shift - start) / H) + 1;
  if (N > 24 * 366 * 6) throw new Error('That is more than six years of hourly data — please upload at most the last 2–3 years.');
  const sum = new Float64Array(N), cntH = new Float64Array(N), mx = new Float64Array(N).fill(-Infinity), perHour = Math.max(1, Math.round(60 / Math.min(step, 60)));
  for (let i = 0; i < T.length; i++) {
    const h = Math.floor((T[i] - shift - start) / H); if (h < 0 || h >= N) continue;
    const kw = unit === 'kWh' ? V[i] * (60 / Math.min(step, 60)) : V[i];                       // kWh per interval → average kW during the interval
    sum[h] += kw; cntH[h]++; if (kw > mx[h]) mx[h] = kw;
  }
  const y = new Float64Array(N).fill(NaN), hourMax = new Float64Array(N).fill(NaN);
  for (let h = 0; h < N; h++) if (cntH[h] >= Math.max(1, Math.ceil(perHour * 0.5))) { y[h] = sum[h] / cntH[h]; hourMax[h] = mx[h]; }
  // intra-hour peak uplift: how much higher the highest reading in an hour is than the hourly average, in the busiest hours (TNB bills the highest 30 minutes)
  let mdUplift = 0;
  if (step <= 30) { const ratios = []; const idx = [...y.keys()].filter((i) => y[i] === y[i]).sort((a, b) => y[b] - y[a]).slice(0, Math.max(10, Math.floor(N / 20))); for (const i of idx) if (y[i] > 0) ratios.push(hourMax[i] / y[i]); if (ratios.length) { ratios.sort((a, b) => a - b); mdUplift = Math.max(0, (ratios[Math.floor(ratios.length / 2)] - 1) * 100); } }
  return { startMs: start, y, hourMax, intervalMin: step, mdUplift, stats: { rows: rows.length, usedRows: T.length, badTime, badVal, duplicates: dups, sorted } };
}

// ---------------------------------------------------------------- cleaning
function medianOf(a) { const b = Float64Array.from(a).sort(); return b.length ? b[Math.floor(b.length / 2)] : NaN; }

/** Removes impossible readings, flags dead-meter stretches, interpolates short gaps, trims the ends. Returns { y, startMs, report }. */
export function cleanSeries(y0, startMs) {
  const n = y0.length, y = Float64Array.from(y0), rep = { negative: 0, zeros: 0, flatline: 0, spikes: 0, interpolated: 0, trimmedStart: 0, trimmedEnd: 0 };
  for (let i = 0; i < n; i++) if (y[i] === y[i]) { if (y[i] < 0) { y[i] = NaN; rep.negative++; } }
  const med = medianOf(y.filter((v) => v === v && v > 0)); 
  for (let i = 0; i < n; i++) if (y[i] === 0 && med > 5) { y[i] = NaN; rep.zeros++; }                      // exact zeros in a building that normally draws power = meter dropout
  for (let i = 0; i < n;) { let j = i; while (j + 1 < n && y[j + 1] === y[i] && y[i] === y[i]) j++; if (j - i + 1 >= 48) { for (let k = i; k <= j; k++) y[k] = NaN; rep.flatline += j - i + 1; } i = j + 1; }   // stuck meter
  // spikes: a reading is compared with the SAME hour of the week in neighbouring weeks (an office's daytime peak is normal, its night level is not a yardstick),
  // and only an ISOLATED jump counts — a whole holiday or a busy afternoon is behaviour, not a meter glitch.
  const lags = [-504, -336, -168, 168, 336, 504], r = new Float64Array(n).fill(NaN), nb = new Float64Array(n).fill(NaN), absr = [];
  for (let i = 0; i < n; i++) {
    if (!(y[i] === y[i])) continue; const vals = [];
    for (const l of lags) { const j = i + l; if (j >= 0 && j < n && y[j] === y[j]) vals.push(y[j]); }
    if (vals.length >= 3) { const m = medianOf(vals); nb[i] = m; r[i] = y[i] - m; absr.push(Math.abs(r[i])); }
  }
  const scale = 1.4826 * (absr.length ? medianOf(absr) : 0), flag = [];
  for (let i = 0; i < n; i++) {
    if (!(r[i] === r[i])) continue; const dev = Math.abs(r[i]);
    if (dev > Math.max(8 * scale, 0.5 * Math.abs(nb[i]), 1e-9) && !(i > 0 && Math.abs(r[i - 1]) >= 0.5 * dev) && !(i < n - 1 && Math.abs(r[i + 1]) >= 0.5 * dev)) flag.push(i);
  }
  for (const i of flag) { y[i] = NaN; rep.spikes++; }
  for (let i = 0; i < n;) {                                                                               // interpolate gaps of up to 6 hours
    if (y[i] === y[i]) { i++; continue; } let j = i; while (j < n && !(y[j] === y[j])) j++;
    const len = j - i; if (i > 0 && j < n && len <= 6) { for (let k = i; k < j; k++) y[k] = y[i - 1] + ((y[j] - y[i - 1]) * (k - i + 1)) / (len + 1); rep.interpolated += len; } i = j;
  }
  let a = 0, b = n - 1; while (a < n && !(y[a] === y[a])) a++; while (b > a && !(y[b] === y[b])) b--;
  rep.trimmedStart = a; rep.trimmedEnd = n - 1 - b;
  const out = y.slice(a, b + 1); return { y: out, startMs: startMs + a * H, report: rep };
}

/** Plain-language summary of the cleaned series. */
export function summarize(y, startMs, nowMs = Date.now()) {
  const n = y.length; let valid = 0, longest = 0, run = 0, tail = 0;
  for (let i = 0; i < n; i++) { if (y[i] === y[i]) { valid++; run = 0; } else { run++; if (run > longest) longest = run; } }
  for (let i = n - 1; i >= 0 && !(y[i] === y[i]); i--) tail++;
  const days = Math.round(valid / 24), endMs = startMs + (n - 1) * H;
  let mean = 0, max = 0; for (let i = 0; i < n; i++) if (y[i] === y[i]) { mean += y[i]; if (y[i] > max) max = y[i]; } mean /= Math.max(1, valid);
  const level = days >= 90 ? 'ok' : days >= 35 ? 'limited' : 'insufficient';
  return { hours: n, validHours: valid, validDays: days, completeness: (valid / n) * 100, longestGapHours: longest, tailGap: tail, startMs, endMs, meanKw: mean, maxKw: max, ageDays: (nowMs - endMs) / 864e5, level };
}

/** Weekdays whose total looks like an off-day (holiday / closure): < `ratio` of the typical weekday level around them. */
export function detectClosedDays(y, startMs, offDows = [5, 6], ratio = 0.6) {
  const n = Math.floor(y.length / 24), dm = new Float64Array(n).fill(NaN), dw = new Uint8Array(n);
  for (let d = 0; d < n; d++) { let s = 0, c = 0; for (let k = 0; k < 24; k++) { const v = y[d * 24 + k]; if (v === v) { s += v; c++; } } if (c >= 20) dm[d] = s / c; dw[d] = (((Math.floor(startMs / 864e5) + d + 3) % 7) + 7) % 7; }
  const out = [];
  for (let d = 0; d < n; d++) {
    if (!(dm[d] === dm[d]) || offDows.includes(dw[d])) continue; const ref = [];
    for (let k = Math.max(0, d - 21); k <= Math.min(n - 1, d + 21); k++) if (k !== d && dm[k] === dm[k] && !offDows.includes(dw[k])) ref.push(dm[k]);
    if (ref.length >= 8 && dm[d] < ratio * medianOf(ref)) out.push({ dayNum: Math.floor(startMs / 864e5) + d, ratio: dm[d] / medianOf(ref) });
  }
  return out;
}
export const dayNumToStr = (dn) => new Date(dn * 864e5).toISOString().slice(0, 10);

/** Weekdays on which this building is clearly quieter than its busiest weekday (below `ratio` of it). Returns weekday numbers, Mon = 0. */
export function suggestOffDays(y, startMs, ratio = 0.8) {
  const sum = new Float64Array(7), cnt = new Float64Array(7);
  for (let i = 0; i < y.length; i++) if (y[i] === y[i]) { const dw = (((Math.floor((startMs + i * H) / 864e5) + 3) % 7) + 7) % 7; sum[dw] += y[i]; cnt[dw]++; }
  const m = Array.from(sum, (v, k) => (cnt[k] ? v / cnt[k] : NaN)), mx = Math.max(...m.filter((v) => v === v));
  return m.map((v, k) => (v < ratio * mx ? k : -1)).filter((k) => k >= 0);
}
