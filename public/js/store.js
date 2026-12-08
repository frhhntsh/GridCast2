// GridCast – application state. One building at a time: its meter history (uploaded by the manager, or a built-in demo), the settings that
// describe it, the model trained on it (in a Web Worker), and the "live" numbers derived from all of that.
import { TARIFF_PRESETS } from './engine.js';
import { buildLive } from './live.js';
import { suggestOffDays } from './ingest.js';
import { trainPipeline, verdict } from './forecast.js';

const KEY = 'gridcast.v3', H = 3.6e6;
export const MODES = { demo: 'demo', upload: 'upload' };

export const defaultLevers = () => ([
  { id: 'hvac', type: 'hvac', on: true, share: 50, cut: 12, start: 14, end: 18, backPct: 30, spread: 4 },
  { id: 'light', type: 'light', on: false, share: 15, cut: 40, start: 9, end: 18, backPct: 0, spread: 1 },
  { id: 'ev', type: 'ev', on: false, share: 6, cut: 100, start: 14, end: 22, backPct: 100, spread: 4 },
  { id: 'pump', type: 'pump', on: false, share: 5, cut: 100, start: 14, end: 20, backPct: 100, spread: 3 },
  { id: 'equip', type: 'equip', on: false, share: 8, cut: 50, start: 14, end: 18, backPct: 0, spread: 1 },
]);

export const defaultSettings = () => ({
  managerName: '', company: '', building: 'My building', type: 'Office tower', floorArea: 0, demoPeakKw: 2000,
  offDays: [5, 6], holidays: [], tariff: { ...TARIFF_PRESETS.mvtou }, mdUplift: 0, margin: 3,
  strategy: 'shift', flexKw: 0, flexHours: 4, reboundPct: 5, capPct: 8,
  scn: { weekdaysOnly: true, scope: 'rest', setC: 24, limitC: 26, tau: 6, perDeg: 6, levers: defaultLevers() },
  setupDone: false,
});

export const S = {
  page: 'setup', mode: null, demoId: null, demoRaw: null,
  data: null,           // { name, startMs, y (cleaned hourly kW), truth (demo only: the full series incl. the "future"), intervalMin, report, summary, source }
  O: 0,                 // index of the last observed hour ("now")
  settings: null, model: null, modelState: { state: 'none', p: 0, label: '', error: '' }, live: null, verdict: null,
  holidayCandidates: [], whatDay: null, pins: [], plan: null, benchmark: null, validation: null,
  _worker: null, _jobId: 0, _pendingO: null,
};

// ---------------------------------------------------------------- persistence
const b64 = {
  enc: (f32) => { const u = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); },
  dec: (str) => { const s = atob(str), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Float32Array(u.buffer); },
};
export function save() {
  try {
    const d = S.data && S.mode === MODES.upload ? { name: S.data.name, startMs: S.data.startMs, y: b64.enc(Float32Array.from(S.data.y)), intervalMin: S.data.intervalMin, report: S.data.report, source: S.data.source } : null;
    localStorage.setItem(KEY, JSON.stringify({ settings: S.settings, mode: S.mode, demoId: S.demoId, O: S.mode === MODES.demo ? S.O : null, data: d }));
    return true;
  } catch (e) { return false; }
}
/** Forget the saved building without reloading (used by the "?fresh" start-up option). */
export function clearSaved() { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } }
export function resetAll() { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } location.reload(); }

const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : d);
export function sanitize(raw) {
  const d = defaultSettings(), s = { ...d, ...(raw && typeof raw === 'object' ? raw : {}) };
  for (const k of ['managerName', 'company', 'building', 'type']) if (typeof s[k] !== 'string') s[k] = d[k];
  s.floorArea = num(s.floorArea, 0, 5e6, 0); s.demoPeakKw = num(s.demoPeakKw, 100, 50000, 2000); s.mdUplift = num(s.mdUplift, 0, 50, 0); s.margin = num(s.margin, 0, 30, 3);
  s.flexKw = num(s.flexKw, 0, 1e6, 0); s.flexHours = num(s.flexHours, 1, 8, 4); s.reboundPct = num(s.reboundPct, 0, 50, 5); s.capPct = num(s.capPct, 1, 50, 8);
  s.offDays = Array.isArray(s.offDays) ? s.offDays.filter((x) => Number.isInteger(x) && x >= 0 && x <= 6) : d.offDays;
  s.holidays = Array.isArray(s.holidays) ? [...new Set(s.holidays.filter((x) => Number.isInteger(x) && x > 10000 && x < 100000))].sort((a, b) => a - b) : [];
  if (!['shift', 'curtail', 'cap'].includes(s.strategy)) s.strategy = 'shift';
  const t = s.tariff && typeof s.tariff === 'object' ? s.tariff : {}, dt = d.tariff, tt = { ...dt, ...t };
  for (const [k, lo, hi] of [['energyPeak', 0, 5], ['energyOff', 0, 5], ['capacity', 0, 1000], ['network', 0, 1000], ['retail', 0, 1e6], ['afaSen', -100, 100], ['otherPct', 0, 100]]) tt[k] = num(tt[k], lo, hi, dt[k]);
  tt.peakStart = num(tt.peakStart, 0, 24, dt.peakStart); tt.peakEnd = num(tt.peakEnd, 0, 24, dt.peakEnd); if (tt.peakEnd <= tt.peakStart) { tt.peakStart = dt.peakStart; tt.peakEnd = dt.peakEnd; }
  tt.offDays = Array.isArray(tt.offDays) ? tt.offDays.filter((x) => Number.isInteger(x) && x >= 0 && x <= 6) : dt.offDays; tt.mdPeakOnly = !!tt.mdPeakOnly; tt.id = tt.id || 'custom'; tt.name = tt.name || 'Custom tariff'; s.tariff = tt;
  const sc = { ...d.scn, ...(s.scn && typeof s.scn === 'object' ? s.scn : {}) }, dl = defaultLevers();
  sc.levers = dl.map((L) => { const g = Array.isArray(sc.levers) ? sc.levers.find((x) => x && x.id === L.id) : null, m = { ...L, ...(g || {}) };
    m.on = !!m.on; m.share = num(m.share, 0, 90, L.share); m.cut = num(m.cut, 0, 100, L.cut); m.start = Math.round(num(m.start, 0, 23, L.start)); m.end = Math.round(num(m.end, 1, 24, L.end)); if (m.end <= m.start) { m.start = L.start; m.end = L.end; }
    m.backPct = num(m.backPct, 0, 100, L.backPct); m.spread = Math.round(num(m.spread, 1, 8, L.spread)); return m; });
  sc.setC = num(sc.setC, 18, 30, 24); sc.limitC = num(sc.limitC, 22, 32, 26); sc.tau = num(sc.tau, 1, 24, 6); sc.perDeg = num(sc.perDeg, 1, 20, 6); sc.weekdaysOnly = sc.weekdaysOnly !== false; sc.scope = sc.scope === 'typical' ? 'typical' : 'rest'; s.scn = sc; s.setupDone = !!s.setupDone;
  return s;
}

/** Restore the previous session. Returns true (upload restored), 'demo' (demo to reload) or false. */
export function restore() {
  S.settings = defaultSettings();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null'); if (!raw) return false;
    S.settings = sanitize(raw.settings); S.mode = raw.mode; S.demoId = raw.demoId;
    if (raw.mode === MODES.upload && raw.data && raw.data.y) { const y = Float64Array.from(b64.dec(raw.data.y)); S.data = { name: raw.data.name, startMs: raw.data.startMs, y, intervalMin: raw.data.intervalMin, report: raw.data.report, source: raw.data.source || 'upload', truth: null }; S.O = y.length - 1; return true; }
    if (raw.mode === MODES.demo && raw.demoId) { S._pendingO = raw.O; return 'demo'; }
  } catch (e) { /* corrupted storage: start fresh */ }
  return false;
}

// ---------------------------------------------------------------- tariff / settings helpers
export const activeTariff = () => ({ ...S.settings.tariff, offDates: S.settings.holidays, mdUplift: S.settings.mdUplift });
export const settingsOff = () => ({ dows: S.settings.offDays, dates: S.settings.holidays });
export const peakKwHistory = () => { const y = S.data ? S.data.y.subarray(0, S.O + 1) : []; let m = 0; for (const v of y) if (v === v && v > m) m = v; return m; };
export const defaultFlexKw = () => Math.round((peakKwHistory() * 0.1) / 10) * 10;

// ---------------------------------------------------------------- demo buildings
export async function loadDemoList() {
  if (S.demoRaw) return S.demoRaw;
  const r = await fetch('data/demo_datasets.json?v=1'); if (!r.ok) throw new Error('demo data could not be loaded');
  S.demoRaw = (await r.json()).datasets; return S.demoRaw;
}
export async function useDemo(id, presentIso) {
  const list = await loadDemoList(), d = list.find((x) => x.id === id); if (!d) throw new Error('unknown demo');
  const startMs = Date.parse(d.start + ':00Z'), scale = d.scale_to_building ? S.settings.demoPeakKw / Math.max(...d.values.filter((v) => v != null)) : 1;
  const truth = Float64Array.from(d.values, (v) => (v == null ? NaN : v * scale));
  S.mode = MODES.demo; S.demoId = id; S.data = { name: d.name, startMs, y: truth, truth, intervalMin: 60, report: null, source: d.source, loadShares: d.load_shares_pct || null, weekendNote: d.weekend_note || '' };
  setPresent(presentIso || d.default_present); S.holidayCandidates = [];
  if (!S.settings.setupDone) S.settings.offDays = suggestOffDays(S.data.y.subarray(0, S.O + 1), startMs);
}
export function setPresent(iso) {
  const ms = Date.parse(iso.length === 16 ? iso + ':00Z' : iso), n = S.data.truth.length;
  S.O = Math.max(24 * 60, Math.min(n - 24 * 8, Math.round((ms - S.data.startMs) / H)));
}
export const demoWindow = () => ({ min: S.data.startMs + 24 * 90 * H, max: S.data.startMs + (S.data.truth.length - 24 * 8) * H });
/** The observed part of the series for modelling: in demo mode everything after the present is hidden from the model. */
export const observed = () => S.data.y.slice(0, S.O + 1);

// ---------------------------------------------------------------- training (Web Worker; falls back to the main thread)
export function startTraining(onUpdate) {
  const job = ++S._jobId, y = observed(), off = settingsOff();
  S.modelState = { state: 'training', p: 0, label: 'Starting…', error: '' }; S.model = null; S.live = null; onUpdate();
  const done = (model) => { if (job !== S._jobId) return; S.model = model; S.verdict = verdict(model); S.modelStale = false; S.modelState = { state: 'ready', p: 1, label: 'Ready', error: '' }; recompute(); onUpdate(); };
  const fail = (msg) => { if (job !== S._jobId) return; S.modelState = { state: 'error', p: 0, label: '', error: msg }; onUpdate(); };
  try {
    if (typeof Worker === 'undefined') throw new Error('no worker');
    if (S._worker) S._worker.terminate();
    const w = S._worker = new Worker('js/worker.js', { type: 'module' });
    w.onmessage = (e) => { const m = e.data; if (m.id !== job) return; if (m.type === 'progress') { S.modelState.p = m.p; S.modelState.label = m.label; onUpdate(true); } else if (m.type === 'done') { done(m.model); w.terminate(); } else if (m.type === 'error') { fail(m.message); w.terminate(); } };
    w.onerror = (e) => fail(e.message || 'The background trainer could not start.');
    w.postMessage({ id: job, y, startMs: S.data.startMs, off });
  } catch (e) {
    setTimeout(() => { try { done(trainPipeline(y, S.data.startMs, { off }, (p, label) => { S.modelState.p = p; S.modelState.label = label; })); } catch (err) { fail(err.message); } }, 30);
  }
}

/** Recompute everything that depends on the model, the "now" index or the settings (cheap: no retraining). */
export function recompute() {
  if (!S.model || !S.data) { S.live = null; return; }
  S.live = buildLive({ y: S.mode === MODES.demo ? S.data.truth : S.data.y, startMs: S.data.startMs, O: S.O, model: S.model, tariff: activeTariff(), marginPct: S.settings.margin });
}
/** Demo only: let time pass by `hours` without retraining (the live system re-forecasts every hour from the new reading). */
export function advance(hours) {
  const n = S.data.truth.length; S.O = Math.min(n - 24 * 8, S.O + hours); recompute(); save();
}
