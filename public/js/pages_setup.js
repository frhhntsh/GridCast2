// Page: Setup – choose the building's data (upload your own, or a demo), describe the building, train the model.
import { h, nf, fmtDate, fmtHour, kw } from './dom.js';
import { S, MODES, save, useDemo, demoWindow, startTraining, loadDemoList, peakKwHistory, defaultFlexKw, resetAll } from './store.js';
import { parseCSV, guessColumns, detectDateOrder, buildHourly, cleanSeries, summarize, detectClosedDays, dayNumToStr, suggestOffDays } from './ingest.js';
import { TARIFF_PRESETS, DAY_NAMES } from './engine.js';
import { hooks, section, card, seg, callout } from './ui.js';

const W = { fileName: '', rows: null, delim: ',', guess: null, opts: null, result: null, error: '', busy: false, demos: null };
const TYPES = ['Office tower', 'Shopping mall', 'Hotel', 'Hospital', 'University / college', 'Data room / lab', 'Mixed-use', 'Other'];
const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const field = (label, input, hint) => h('label', { class: 'field' }, h('span', null, label), input, hint ? h('small', null, hint) : null);

// ---------------------------------------------------------------- upload wizard
async function onFile(file) {
  W.error = ''; W.result = null; W.fileName = file.name; W.busy = true; hooks.rerender();
  try {
    if (/\.xlsx?$/i.test(file.name)) throw new Error('Excel files are not read directly yet — in Excel choose File → Save As → CSV (Comma delimited) and upload that.');
    const text = await file.text(), p = parseCSV(text), g = guessColumns(p.rows);
    if (p.rows.length < 50) throw new Error('That file has fewer than 50 rows. Please upload the full meter export (at least 5 weeks of hourly or finer readings).');
    if (g.tCol < 0) throw new Error('I could not find a timestamp column. The first column should contain dates and times, for example 2025-03-14 13:00.');
    if (g.vCol < 0) throw new Error('I could not find a column of numbers for the load. Make sure the export has a kW or kWh column.');
    const body = p.rows.slice(g.hasHeader ? 1 : 0);
    W.rows = body; W.delim = p.delim; W.guess = g; W.opts = { tCol: g.tCol, vCol: g.vCol, unit: g.unit, stamp: 'start', fmt: detectDateOrder(body.slice(0, 3000).map((r) => r[g.tCol])) };
  } catch (e) { W.error = e.message; W.rows = null; }
  W.busy = false; hooks.rerender();
}

function readData() {
  W.error = ''; W.result = null;
  try {
    const hrs = buildHourly(W.rows, W.opts), c = cleanSeries(hrs.y, hrs.startMs);
    if (c.y.length < 48) { const r = c.report; throw new Error(`After removing impossible readings almost nothing was left (${r.zeros || 0} zeros, ${r.flatline || 0} hours of a frozen meter value, ${r.negative || 0} negative values, ${r.spikes || 0} spikes). This usually means a faulty meter or the wrong load column — please check the export.`); }
    const sum = summarize(c.y, c.startMs);
    W.result = { ...hrs, cleaned: c, summary: sum };
    W.result.suggestedOff = suggestOffDays(c.y, c.startMs);
    if (sum.level !== 'insufficient') S.holidayCandidates = detectClosedDays(c.y, c.startMs, W.result.suggestedOff);
  } catch (e) { W.error = e.message; }
  hooks.rerender();
}

function acceptData() {
  const r = W.result; if (!r || r.summary.level === 'insufficient') return;
  S.mode = MODES.upload; S.demoId = null;
  S.data = { name: W.fileName.replace(/\.[^.]+$/, ''), startMs: r.cleaned.startMs, y: r.cleaned.y, truth: null, intervalMin: r.intervalMin, report: { clean: r.cleaned.report, ingest: r.stats, summary: r.summary }, source: 'uploaded by the building manager' };
  S.O = r.cleaned.y.length - 1; S.model = null; S.live = null; S.verdict = null; S.modelState = { state: 'none', p: 0, label: '', error: '' };
  if (!S.settings.setupDone) S.settings.offDays = r.suggestedOff || S.settings.offDays;
  if (r.mdUplift > 0 && !S.settings.mdUplift) S.settings.mdUplift = Math.round(r.mdUplift * 10) / 10;
  if (!S.settings.flexKw) S.settings.flexKw = defaultFlexKw();
  save(); W.rows = null; W.result = null; hooks.rerender();
}

function dataSection() {
  const have = S.data && S.mode === MODES.upload, sel = (key, options, cur, labelOf) => h('select', { class: 'sel', onchange: (e) => { W.opts[key] = key === 'tCol' || key === 'vCol' ? +e.target.value : e.target.value; W.result = null; hooks.rerender(); } }, options.map((o) => h('option', { value: o, selected: o === cur }, labelOf ? labelOf(o) : o)));
  const picker = h('div', { class: 'drop' }, h('div', { style: 'font-family:var(--serif);font-size:20px;font-weight:600' }, W.fileName ? `File: ${W.fileName}` : 'Choose your meter export (CSV)'),
    h('p', { class: 'tiny', style: 'margin:6px 0 12px' }, 'Hourly, 30-minute or 15-minute readings from your smart meter or BMS, with a date-time column and a kW or kWh column. At least 5 weeks; 3–12 months is much better. Your file stays in this browser — it is not uploaded anywhere.'),
    h('input', { type: 'file', accept: '.csv,.txt,text/csv', id: 'fileIn', onchange: (e) => e.target.files[0] && onFile(e.target.files[0]) }),
    h('p', { class: 'tiny', style: 'margin-top:10px' }, 'No file handy? Try a sample: ', h('a', { href: 'sample_data/sample_hourly_kw.csv', download: '' }, 'hourly kW'), ' · ', h('a', { href: 'sample_data/sample_30min_kwh_smart_meter.csv', download: '' }, '30-minute kWh (smart-meter style)'), '.'));
  const parts = [picker];
  if (W.busy) parts.push(h('p', { class: 'muted', style: 'margin-top:12px' }, 'Reading the file…'));
  if (W.error) parts.push(h('div', { class: 'callout bad-callout', style: 'margin-top:14px' }, W.error));
  if (W.rows) {
    const g = W.guess, prev = W.rows.slice(0, 4);
    parts.push(h('div', { style: 'margin-top:18px' }, h('div', { class: 'label' }, 'What the file looks like'),
      h('div', { style: 'overflow-x:auto' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, g.header.map((x) => h('th', null, x)))), h('tbody', null, prev.map((r) => h('tr', null, g.header.map((_, j) => h('td', null, r[j] ?? '')))))))));
    const idx = g.header.map((_, i) => i);
    parts.push(h('div', { class: 'grid g2', style: 'margin-top:14px' },
      field('Date-time column', sel('tCol', idx, W.opts.tCol, (i) => g.header[i])), field('Load column', sel('vCol', idx, W.opts.vCol, (i) => g.header[i])),
      field('The load column is in', sel('unit', ['kW', 'kWh'], W.opts.unit, (u) => (u === 'kW' ? 'kW (average power)' : 'kWh (energy used in each interval)'))),
      field('Each timestamp marks the', sel('stamp', ['start', 'end'], W.opts.stamp, (u) => `${u} of the interval`)),
      field('Date order, e.g. 03/04/2025', sel('fmt', ['dmy', 'mdy'], W.opts.fmt, (u) => (u === 'dmy' ? 'day / month / year (Malaysia)' : 'month / day / year (US)')))));
    parts.push(h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: readData }, 'Read and check the data')));
  }
  if (W.result) parts.push(resultCard());
  if (have && !W.rows) parts.push(h('div', { class: 'callout', style: 'margin-top:14px' }, `Using ${S.data.name}: ${summaryLine(S.data.report.summary)}. Choose another file above to replace it.`));
  return card('', h('h3', null, '1 · Your meter data'), ...parts);
}

const summaryLine = (s) => `${fmtDate(s.startMs, true)} → ${fmtDate(s.endMs, true)}, ${nf(s.validDays)} days of data, ${nf(s.completeness, 0)}% complete`;

function resultCard() {
  const r = W.result, s = r.summary, rep = r.cleaned.report, lv = { ok: ['ok', 'Good amount of history'], limited: ['watch', 'Usable, but short — accuracy improves with 3–6 months'], insufficient: ['alert', 'Not enough data yet'] }[s.level];
  const stale = s.ageDays > 2 ? `The last reading is ${Math.round(s.ageDays)} days old. GridCast forecasts forward from the last reading, so upload a fresh export to get an outlook for today.` : '';
  const items = [`Read ${nf(r.intervalMin === 60 ? s.hours : r.stats.usedRows)} ${r.intervalMin === 60 ? 'hourly' : r.intervalMin + '-minute'} readings → ${nf(s.hours)} hours (${fmtDate(s.startMs, true)} → ${fmtDate(s.endMs, true)}).`,
    `${nf(s.validDays)} days with usable data (${nf(s.completeness, 0)}% of the period); longest gap ${nf(s.longestGapHours)} h.`];
  const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, fixed = [rep.zeros && `${pl(rep.zeros, 'zero reading')} (treated as meter dropouts)`, rep.spikes && `${pl(rep.spikes, 'extreme spike')} removed`, rep.flatline && `${pl(rep.flatline, 'hour')} of a frozen meter value removed`, rep.negative && `${pl(rep.negative, 'negative value')} removed`, rep.interpolated && `${pl(rep.interpolated, 'short gap')} filled`].filter(Boolean);
  return h('div', { style: 'margin-top:18px' }, h('div', { style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap' }, h('span', { class: 'sticker ' + lv[0] }, lv[1])),
    h('ul', { class: 'todo', style: 'margin-top:12px' }, items.map((x) => h('li', null, h('span', { class: 'n' }, '✓'), h('div', null, x)))),
    fixed.length ? h('p', { class: 'tiny', style: 'margin-top:8px' }, 'Cleaned: ' + fixed.join(' · ') + '.') : null,
    stale ? h('p', { style: 'margin-top:8px', class: 'bad' }, stale) : null,
    r.mdUplift > 0 ? h('p', { class: 'tiny', style: 'margin-top:6px' }, `Your sub-hourly data shows the highest 30-minute peaks run about ${nf(r.mdUplift, 1)}% above the hourly average; GridCast will add this to the peak-charge estimate.`) : null,
    s.level === 'insufficient' ? h('p', { class: 'bad', style: 'margin-top:10px' }, `GridCast needs at least 35 days (5 weeks) of usable data to learn a building (you have ${s.validDays}). Please upload a longer export.`) : h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn', onclick: acceptData }, 'Use this data')));
}

// ---------------------------------------------------------------- demo
function demoSection() {
  const list = W.demos;
  if (!list) { loadDemoList().then((l) => { W.demos = l; hooks.rerender(); }).catch(() => {}); return card('', h('h3', null, 'Or try a demo building'), h('p', { class: 'muted' }, 'Loading…')); }
  const cur = S.mode === MODES.demo ? S.demoId : list[0].id; let chosen = cur, pres = null;
  const d = () => list.find((x) => x.id === chosen), dwin = () => { const raw = d(); const start = Date.parse(raw.start + ':00Z'); return { min: start + 24 * 90 * 3.6e6, max: start + (raw.values.length - 24 * 8) * 3.6e6 }; };
  const idSel = h('select', { class: 'sel', onchange: (e) => { chosen = e.target.value; const w = dwin(); pres.min = iso(w.min).slice(0, 10); pres.max = iso(w.max).slice(0, 10); pres.value = d().default_present.slice(0, 10); } }, list.map((x) => h('option', { value: x.id, selected: x.id === chosen }, x.name)));
  const w0 = dwin(); pres = h('input', { type: 'date', min: iso(w0.min).slice(0, 10), max: iso(w0.max).slice(0, 10), value: (S.mode === MODES.demo ? iso(S.data.startMs + S.O * 3.6e6) : d().default_present).slice(0, 10) });
  const hr = h('input', { type: 'number', min: 0, max: 23, value: 8, style: 'max-width:90px' });
  return card('', h('h3', null, 'Or try a demo building'), h('p', { class: 'tiny', style: 'margin:4px 0 12px' }, 'Demo buildings come with a full history. Pick a “present” date: GridCast learns only from what happened before it, forecasts forward — and you can then compare with what really happened afterwards.'),
    field('Demo building', idSel), h('div', { class: 'grid g2' }, field('Pretend it is (date)', pres), field('… at this hour', hr)),
    S.settings && chosen === 'sewa' ? field('Scale the demo to a building with a highest demand of (kW)', h('input', { type: 'number', min: 100, max: 50000, step: 100, value: S.settings.demoPeakKw, onchange: (e) => { S.settings.demoPeakKw = +e.target.value || 2000; save(); } })) : null,
    h('button', { class: 'btn', onclick: async () => { await useDemo(chosen, `${pres.value}T${String(Math.min(23, Math.max(0, +hr.value || 0))).padStart(2, '0')}:00`); S.model = null; S.live = null; S.verdict = null; S.modelState = { state: 'none', p: 0, label: '', error: '' }; if (!S.settings.flexKw) S.settings.flexKw = defaultFlexKw(); save(); hooks.rerender(); } }, 'Use this demo'));
}

// ---------------------------------------------------------------- building profile
function profileSection() {
  const s = S.settings, set = (k, v) => { s[k] = v; save(); hooks.rerender(); };
  const txt = (k, label, hint) => field(label, h('input', { type: 'text', value: s[k], onchange: (e) => set(k, e.target.value) }), hint);
  const numF = (label, get, setv, o = {}) => field(label, h('input', { type: 'number', value: get(), step: o.step || 1, min: o.min ?? 0, max: o.max, onchange: (e) => { const v = parseFloat(e.target.value); if (!isNaN(v)) { setv(v); save(); hooks.rerender(); } } }), o.hint);
  const tSel = h('select', { class: 'sel', onchange: (e) => { const id = e.target.value; s.tariff = id === 'custom' ? { ...s.tariff, id: 'custom', name: 'Custom tariff' } : { ...TARIFF_PRESETS[id] }; save(); hooks.rerender(); } },
    [...Object.values(TARIFF_PRESETS), { id: 'custom', name: 'Custom tariff', note: 'Edited rates' }].map((t) => h('option', { value: t.id, selected: t.id === s.tariff.id }, `${t.name} — ${t.note}`)));
  const holIn = h('input', { type: 'date' }), cand = S.holidayCandidates.filter((c) => !s.holidays.includes(c.dayNum));
  return card('', h('h3', null, '2 · Your building'),
    h('div', { class: 'grid g2', style: 'margin-top:8px' }, txt('building', 'Building name'), txt('managerName', 'Your first name')),
    h('div', { class: 'grid g2' }, field('Building type', h('select', { class: 'sel', onchange: (e) => set('type', e.target.value) }, TYPES.map((t) => h('option', { selected: t === s.type }, t)))),
      numF('Floor area (m²)', () => s.floorArea || '', (v) => { s.floorArea = v; }, { step: 100, hint: 'Optional — used to show your energy intensity.' })),
    S.data ? h('p', { class: 'tiny', style: 'margin:-4px 0 12px' }, `Highest hourly demand in your data: ${kw(peakKwHistory())}${s.floorArea ? ` · ${nf((peakKwHistory() * 1000) / s.floorArea, 0)} W/m²` : ''}`) : null,
    field('Which days is the building closed or quiet every week?', h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' }, DAY_NAMES.map((dn, k) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: s.offDays.includes(k), onchange: (e) => { s.offDays = e.target.checked ? [...new Set([...s.offDays, k])] : s.offDays.filter((x) => x !== k); save(); S.modelStale = true; hooks.rerender(); } }), dn))), S.data ? `From your data, GridCast suggests: ${suggestOffDays(S.data.y.subarray(0, S.O + 1), S.data.startMs).map((k) => DAY_NAMES[k]).join(', ') || 'no clearly quiet weekday'}. (TNB’s own off-peak days — Saturday, Sunday and public holidays — are fixed by the tariff.)` : 'GridCast learns this from your data; telling it helps.'),
    field('Public holidays / closure days', h('div', null, h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px' }, s.holidays.slice(-24).map((dn) => h('button', { class: 'chipbtn', title: 'remove', onclick: () => { s.holidays = s.holidays.filter((x) => x !== dn); save(); S.modelStale = true; hooks.rerender(); } }, dayNumToStr(dn) + ' ✕'))),
      h('div', { style: 'display:flex;gap:8px;align-items:center' }, holIn, h('button', { class: 'btn ghost small', onclick: () => { if (!holIn.value) return; const dn = Math.floor(Date.parse(holIn.value + 'T00:00:00Z') / 864e5); s.holidays = [...new Set([...s.holidays, dn])].sort((a, b) => a - b); save(); S.modelStale = true; hooks.rerender(); } }, 'Add'))),
      'Include FUTURE holidays too (e.g. next month’s) so the forecast and TNB’s off-peak rate treat them as rest days.'),
    cand.length ? callout(h('b', null, 'These weekdays in your data look like closures: '), cand.slice(0, 10).map((c) => dayNumToStr(c.dayNum)).join(', '), cand.length > 10 ? ` … (+${cand.length - 10})` : '', '. ', h('button', { class: 'chipbtn', onclick: () => { s.holidays = [...new Set([...s.holidays, ...cand.map((c) => c.dayNum)])].sort((a, b) => a - b); save(); S.modelStale = true; hooks.rerender(); } }, 'Treat them as holidays')) : null,
    h('div', { class: 'sec', style: 'margin:18px 0 8px' }, h('div', { class: 'hand' }, 'tariff')),
    field('TNB tariff', tSel, 'Since 1 July 2025 TNB groups customers by voltage. Most commercial buildings are Medium Voltage.'),
    h('div', { class: 'grid g2' }, numF('Fuel adjustment AFA (sen/kWh)', () => s.tariff.afaSen, (v) => { s.tariff.afaSen = v; s.tariff.id = 'custom'; s.tariff.name = 'Custom tariff'; }, { step: 0.01, min: -50, hint: 'Changes every month — check your latest bill.' }),
      numF('Other charges (%)', () => s.tariff.otherPct, (v) => { s.tariff.otherPct = v; }, { step: 0.1, hint: 'KWTBB, service tax etc. if they apply.' })),
    h('div', { class: 'grid g2' }, numF('Peak charge uplift for 30-minute peaks (%)', () => s.mdUplift, (v) => { s.mdUplift = v; }, { step: 0.5, hint: 'TNB bills your highest 30 minutes. Hourly data under-reads it; 3–8% is typical. Auto-filled if your data is sub-hourly.' }),
      numF('Load you could shift or switch off (kW)', () => s.flexKw || '', (v) => { s.flexKw = v; }, { step: 10, hint: 'Used as the default in the Savings and What-if pages.' })));
}

// ---------------------------------------------------------------- training
/** Which model made the forecasts: XGBoost via the local server, or the built-in backup (with the reason). */
export function engineNote(m) {
  const e = m && m.engine; if (!e) return null;
  if (e.name === 'XGBoost') return h('p', { class: 'tiny', style: 'margin-top:10px' }, h('b', null, `Model: XGBoost ${e.version || ''}. `), 'It is trained on your file by a small program running on this computer. XGBoost was chosen because it had the lowest error in our test of XGBoost, LightGBM and CatBoost on the national grid data (15.3, 15.7 and 21.1 MW).');
  return callout(h('b', null, 'Backup model in use. '), `${e.note || 'XGBoost is not available.'} The forecast still works, but it is not XGBoost. To use XGBoost, start GridCast with the start_gridcast file.`);
}
function trainSection() {
  const m = S.modelState, ready = m.state === 'ready', v = S.verdict;
  const canTrain = !!S.data && m.state !== 'training';
  const kids = [h('h3', null, '3 · Train the model')];
  if (!S.data) kids.push(h('p', { class: 'muted', style: 'margin-top:6px' }, 'Choose your data above first.'));
  else {
    kids.push(h('p', { class: 'tiny', style: 'margin:4px 0 12px' }, 'GridCast learns how this building behaves by hour, weekday and holiday, tests itself on your most recent weeks, and keeps the simpler method wherever it is not clearly better. It takes a few seconds and runs on your computer; your data is not sent anywhere else.'));
    kids.push(h('div', { style: 'display:flex;gap:12px;align-items:center;flex-wrap:wrap' }, h('button', { class: 'btn', disabled: !canTrain, onclick: () => startTraining(hooks.rerender) }, ready ? (S.modelStale ? 'Re-train with the new settings' : 'Re-train') : 'Train and start'), S.mode === MODES.demo ? h('span', { class: 'tiny' }, `Present: ${fmtDate(S.data.startMs + S.O * 3.6e6)} ${fmtHour(new Date(S.data.startMs + S.O * 3.6e6).getUTCHours())} — the model sees nothing after this.`) : null));
  }
  if (m.state === 'training') kids.push(h('div', { style: 'margin-top:14px' }, h('div', { class: 'progress' }, h('span', { style: `width:${Math.round(m.p * 100)}%` })), h('p', { class: 'tiny', style: 'margin-top:6px' }, `${Math.round(m.p * 100)}% — ${m.label}`)));
  if (m.state === 'error') kids.push(h('div', { class: 'callout bad-callout', style: 'margin-top:14px' }, m.error));
  if (ready && v) kids.push(h('div', { style: 'margin-top:14px' }, h('span', { class: 'sticker ' + ({ good: 'ok', ok: 'watch', weak: 'alert' }[v.level]) }, { good: 'Model ready', ok: 'Model ready — use with care', weak: 'Weak model' }[v.level]), h('p', { style: 'margin-top:10px' }, v.text), engineNote(S.model),
    h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: () => { S.settings.setupDone = true; save(); hooks.go('now'); } }, 'Open the dashboard →'))));
  return card('', ...kids);
}

export function pageSetup() {
  const intro = S.data ? h('p', null, `Current building: ${S.settings.building} — ${S.mode === MODES.demo ? 'demo data' : 'your uploaded data'}.`) : h('p', null, 'Three steps: give GridCast your building’s meter data, tell it about the building, and let it learn. Everything runs on your computer.');
  return h('div', null, section('Set up your building', null), intro,
    h('div', { class: 'grid g2', style: 'margin-top:18px;align-items:start' }, dataSection(), demoSection()),
    h('div', { style: 'margin-top:20px' }, profileSection()), h('div', { style: 'margin-top:20px' }, trainSection()),
    h('p', { class: 'tiny', style: 'margin-top:18px' }, 'Your data and settings are stored only in this browser. ', h('button', { class: 'chipbtn', onclick: () => { if (confirm('Remove the saved building data and settings from this browser?')) resetAll(); } }, 'Erase everything')));
}
