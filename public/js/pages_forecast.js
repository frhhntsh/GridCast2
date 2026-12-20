// Pages: Now (next hour, this month so far, upcoming risk) and Forecast (7-day outlook and how far to trust it)
import { h, nf, rm, kw, fmtHour, fmtDate } from './dom.js';
import { S, MODES, defaultFlexKw } from './store.js';
import { nextHourStatus, dailyOutlook, peakAt } from './live.js';
import { metrics } from './forecast.js';
import { make, afterMount, COL } from './charts.js';
import { hooks, section, card, stat, chartBox, callout, simBadge, tiles } from './ui.js';

const H = 3.6e6, DS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const lab = (startMs, t) => { const d = new Date(startMs + t * H), hr = d.getUTCHours(); return (hr === 0 || hr === 12 ? `${DS[d.getUTCDay()]} ` : '') + fmtHour(hr).replace('\u00A0', ' '); };
const rangesOf = (flags) => { const out = []; let s = null; flags.forEach((f, i) => { if (f && s === null) s = i; if (s !== null && (!f || i === flags.length - 1)) { out.push([s, f ? i : i - 1]); s = null; } }); return out; };

/** Chart of recent history + forecast (+ the real outcome in demo mode). hist/ahead = number of hours before/after the present. */
function outlookChart(L, hist, ahead, canvas, opts = {}) {
  const O = L.O, y = S.mode === MODES.demo ? S.data.truth : S.data.y, n = hist + ahead, t0 = O - hist + 1;
  const labels = Array.from({ length: n }, (_, i) => lab(L.startMs, t0 + i));
  const used = Array.from({ length: n }, (_, i) => (t0 + i <= O && y[t0 + i] === y[t0 + i] ? Math.round(y[t0 + i]) : null));
  const fcast = Array.from({ length: n }, (_, i) => { const t = t0 + i; return t === O ? Math.round(y[O]) : t > O ? Math.round(L.fc[t - O - 1]) : null; });
  const hi = Array.from({ length: n }, (_, i) => { const t = t0 + i; return t > O ? Math.round(L.hi[t - O - 1]) : t === O ? Math.round(y[O]) : null; });
  const lo = Array.from({ length: n }, (_, i) => { const t = t0 + i; return t > O ? Math.round(L.lo[t - O - 1]) : t === O ? Math.round(y[O]) : null; });
  const truth = S.mode === MODES.demo && S.showTruth !== false ? Array.from({ length: n }, (_, i) => { const t = t0 + i; return t > O && y[t] === y[t] ? Math.round(y[t]) : null; }) : null;
  const peakFlags = Array.from({ length: n }, (_, i) => peakAt(L.tariff, L.startMs, t0 + i));
  const datasets = [
    { label: 'Used', data: used, borderColor: COL.ink, backgroundColor: COL.ink, borderWidth: 3, pointRadius: 0, tension: .3, spanGaps: false },
    { label: 'GridCast forecast', data: fcast, borderColor: COL.teal, borderWidth: 2.6, borderDash: [2, 5], pointRadius: 0, tension: .3 },
    { label: 'Range', data: hi, borderWidth: 0, pointRadius: 0, backgroundColor: 'rgba(15,118,110,.13)', fill: '+1', tension: .3 }, { label: 'range-lo', data: lo, borderWidth: 0, pointRadius: 0, tension: .3 }];
  if (truth) datasets.splice(2, 0, { label: 'What really happened', data: truth, borderColor: '#8A9491', borderWidth: 2, pointRadius: 0, tension: .3 });
  afterMount(() => make(canvas, 'line', { labels, datasets }, { plugins: {
    legend: { labels: { filter: (l) => !['range-lo', 'Range'].includes(l.text) } },
    peakBands: { ranges: rangesOf(peakFlags), label: L.tariff.mdPeakOnly ? 'peak-charge hours' : 'peak-rate hours' },
    hline: { y: opts.noMd ? NaN : L.cur.mdSoFar, label: 'highest so far this month' } },
  scales: { y: { title: { display: true, text: 'kW' } }, x: { ticks: { maxTicksLimit: opts.ticks || 12 } } } }));
}

// ---------------------------------------------------------------- NOW
export function pageNow() {
  const L = S.live, s = S.settings, t = L.tariff, st = nextHourStatus(L), nextD = new Date(L.nextMs), hr = nextD.getUTCHours();
  const flex = s.flexKw || defaultFlexKw(), mdRate = t.capacity + t.network, ageDays = S.mode === MODES.upload ? (Date.now() - L.nowMs) / 864e5 : 0;
  const msgs = {
    alert: `Demand is heading for a new monthly high${st.extra ? `, which could add about <b>${rm(st.extra)}</b> to this month’s bill` : ''}.`,
    watch: `Demand is expected to get close to this month’s highest level (${kw(st.run)}). Keep an eye on it.`,
    ok: st.inMd ? `Comfortably below this month’s highest level (${kw(st.run)}). Nothing to do.` : (t.mdPeakOnly ? 'This hour is outside your peak-charge window, so it can’t raise your monthly peak charge.' : 'Steady demand — nothing to do.'),
    info: 'The month has just started, so the “highest demand” mark is still being set.' }[st.tone];
  const head = h('div', { style: 'margin:20px 0 22px' }, h('h1', { style: 'font-size:clamp(30px,4vw,48px);line-height:1.08' }, `${s.managerName ? s.managerName + ', here’s' : 'Here’s'} what to expect.`),
    h('p', { class: 'muted', style: 'margin-top:8px;font-size:16px' }, `${s.building} · last reading ${fmtDate(L.nowMs)}, ${fmtHour(new Date(L.nowMs).getUTCHours())}`, S.mode === MODES.demo ? h('span', { class: 'tiny' }, '  — demo: the “present” is the date you chose') : null),
    ageDays > 2 ? h('p', { class: 'bad', style: 'margin-top:8px' }, `Your data ends ${Math.round(ageDays)} days ago, so this outlook starts from then. Upload a newer export on the Setup page for today’s forecast.`) : null);
  const hero = h('div', { class: 'hero' }, h('div', { class: 'label' }, `Next hour · ${fmtDate(L.nextMs, true)} ${fmtHour(hr)} – ${fmtHour(hr + 1)}`),
    h('div', { class: 'hero-num' }, nf(st.nxt), h('small', null, 'kW expected')), h('span', { class: 'sticker ' + st.tone }, st.label), h('p', { class: 'msg', html: msgs }),
    h('p', { class: 'tiny', style: 'margin-top:10px;color:rgba(242,250,248,.78)' }, `Likely between ${nf(st.lo)} and ${nf(st.hi)} kW (about 9 times in 10).`));
  const c = L.cur, peakWin = `${fmtHour(t.peakStart)}–${fmtHour(t.peakEnd)}, weekdays`;
  const pTxt = !isNaN(st.p) ? (st.p < 0.01 ? '<1%' : Math.round(st.p * 100) + '%') : (st.tone === 'info' ? 'Not yet set' : 'Not applicable');
  const pSub = !isNaN(st.p) ? 'How likely the next hour is to beat this month’s highest so far.' : st.tone === 'info' ? 'The month has just started, so there is no highest level to beat yet.' : `Outside the peak-charge period (${peakWin}), so this hour can’t set a new monthly peak.`;
  const side = h('div', { class: 'side-stack' },
    stat('Chance of a new monthly peak', pTxt, pSub, 'lilac'),
    stat('Highest so far this month', isNaN(c.mdSoFar) ? '—' : kw(c.mdSoFar), isNaN(c.mdSoFar) ? 'No peak-period reading yet this month' : `sets about ${rm(c.mdSoFar * (1 + (t.mdUplift || 0) / 100) * mdRate)} of this month’s peak charge`, 'sky'),
    stat('Month so far', rm(c.bills.toDate.total), `projected ${rm(c.bills.projected.total)} for the whole month`));

  const { box, canvas } = chartBox(); outlookChart(L, 48, 48, canvas);
  const steps = [];
  if (st.tone === 'alert') { steps.push(`Pause up to <b>${nf(flex)} kW</b> of flexible load for this hour — pre-cooling chillers, pumps, EV chargers.`); steps.push(`That protects up to <b>${rm(Math.min(Math.max(st.nxt - c.mdSoFar, 0), flex) * mdRate * (1 + (t.otherPct || 0) / 100))}</b> of this month’s peak charge.`); }
  else if (st.tone === 'watch') { steps.push('No action needed yet — you are still under this month’s highest level.'); steps.push(`If it keeps rising, be ready to pause <b>${nf(flex)} kW</b> of flexible load.`); }
  else if (!st.inMd && t.mdPeakOnly) { steps.push(`This hour is outside the <b>${fmtHour(t.peakStart)}–${fmtHour(t.peakEnd)}</b> peak window.`); steps.push(`Energy is cheaper now (${nf((t.energyPeak - t.energyOff) * 100, 1)} sen/kWh less than peak) — a good time for EV charging or pre-cooling.`); }
  else steps.push('All calm. No action needed this hour.');
  const risky = L.risk.slice(0, 48).filter((r) => r.level === 'alert' || r.level === 'watch').sort((a, b) => (b.p || 0) - (a.p || 0)).slice(0, 5);
  const todo = card('', h('h3', null, 'What to do right now'), h('ul', { class: 'todo' }, steps.map((x, k) => h('li', null, h('span', { class: 'n' }, k + 1), h('div', { html: x })))),
    h('h4', { style: 'margin:18px 0 8px;font-size:16px' }, 'Hours to watch in the next 2 days'),
    risky.length ? risky.map((r) => h('div', { class: 'row' }, h('div', null, h('b', null, `${fmtDate(L.startMs + r.t * H, true)} · ${fmtHour(new Date(L.startMs + r.t * H).getUTCHours())}`), h('span', { class: 'tiny' }, `expected ${kw(r.pred)} (${nf(r.lo)}–${nf(r.hi)}) · ${Math.round((r.p || 0) * 100)}% chance of a new monthly high`)), h('span', { class: 'tag ' + (r.level === 'alert' ? 'alert' : 'watch') }, r.level === 'alert' ? 'Peak alert' : 'Getting high'))) : h('p', { class: 'tiny' }, 'None — nothing in the next 48 hours is expected to challenge this month’s highest demand.'),
    h('p', { class: 'tiny', style: 'margin-top:12px' }, 'GridCast only recommends — it never switches anything by itself.'));
  const glance = h('div', { class: 'grid g3' },
    stat('Projected bill this month', rm(c.bills.projected.total), `${rm(c.bills.toDate.total)} so far · measured + 7-day forecast + typical week`),
    stat('Projected peak this month', kw(c.bills.projected.mdKw), isNaN(c.mdSoFar) ? 'still being set' : `${kw(c.mdSoFar)} reached so far`, 'peach'),
    stat('Peak charge if nothing changes', rm(c.bills.projected.md), `${nf((c.bills.projected.md / c.bills.projected.total) * 100)}% of the projected bill`, 'lilac'));
  const quick = tiles([['forecast', 'See the 7-day outlook', 'forecast'], ['whatif', 'Try a what-if', 'whatif'], ['savings', 'Plan my savings', 'savings'], ['bills', 'Understand my bill', 'bills']], hooks.go);
  return h('div', null, head, h('div', { class: 'grid g-hero' }, hero, side), section('Last 2 days and next 2 days', 'Dark line = measured, teal dotted = GridCast’s forecast with its range' + (S.mode === MODES.demo && S.showTruth !== false ? ', grey = what really happened afterwards (demo only)' : '') + '.'),
    h('div', { class: 'grid g-wide' }, card('', box), todo), section('This month'), glance, section('What would you like to do next?'), quick);
}

// ---------------------------------------------------------------- FORECAST
export function pageForecast() {
  const L = S.live, m = S.model, t = L.tariff, daily = dailyOutlook(L), y = S.mode === MODES.demo ? S.data.truth : null;
  const { box, canvas } = chartBox('tall'); outlookChart(L, 72, 168, canvas, { ticks: 16 });
  const trust = (i) => (i === 0 ? ['Reliable', 'ok'] : i === 1 ? ['Good', 'ok'] : ['Typical-pattern outlook', 'watch']);
  const table = card('', h('h3', null, 'Day by day'), h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Day', 'Expected peak', 'At', 'Energy', 'Chance of a new monthly peak', 'How much to trust it'].map((x, k) => h('th', { class: k && k < 5 ? 'r' : '' }, x)))),
    h('tbody', null, daily.map((d, i) => { const [tt, cls] = trust(i); const off = S.settings.offDays.includes(((d.dayNum + 3) % 7 + 7) % 7) || S.settings.holidays.includes(d.dayNum);
      return h('tr', null, h('td', null, fmtDate(d.dayNum * 864e5, true), d.partial ? ' (rest of day)' : '', off ? ' · rest day' : ''), h('td', { class: 'r' }, kw(d.peak)), h('td', { class: 'r' }, fmtHour(d.peakHour)), h('td', { class: 'r' }, nf(d.kwh) + ' kWh'),
        h('td', { class: 'r ' + (d.riskMax >= 0.5 ? 'bad' : '') }, !d.judged ? 'n/a' : d.riskMax < 0.01 ? '<1%' : Math.round(d.riskMax * 100) + '%'), h('td', null, h('span', { class: 'tag ' + cls }, tt))); }))),
  );
  let demoKpi = null;
  if (y && S.showTruth !== false) { const a = [], p = []; for (let k = 1; k <= 168; k++) { const v = y[L.O + k]; if (v === v) { a.push(v); p.push(L.fc[k - 1]); } } if (a.length > 24) { const mm = metrics(Float64Array.from(a), Float64Array.from(p)); demoKpi = callout(`Demo check: over the ${a.length} hours that followed, this forecast was off by about ${nf(mm.cv_rmse, 1)}% on average${Math.abs(mm.nmbe) >= 1 ? ` and ran ${nf(Math.abs(mm.nmbe), 1)}% ${mm.nmbe < 0 ? 'high' : 'low'}` : ''}.`); } }
  return h('div', null, section('7-day outlook', `Forecast from ${fmtDate(L.nowMs)} onwards, with the range GridCast expects about 9 times in 10.`, S.mode === MODES.demo ? simBadge() : null), card('', box), demoKpi ? h('div', { style: 'margin-top:14px' }, demoKpi) : null,
    h('div', { style: 'margin-top:20px' }, table),
    h('p', { class: 'tiny', style: 'margin-top:14px' }, 'The next few hours are the most reliable. Further out, a building mostly follows its usual weekly pattern, so days 3–7 are an outlook rather than a promise. Add upcoming public holidays on the Setup page so they are treated as rest days.'),
    h('p', { class: 'tiny', style: 'margin-top:6px' }, m && m.engine ? (m.engine.name === 'XGBoost' ? `Forecast model: XGBoost ${m.engine.version || ''}.` : 'Forecast model: built-in backup model (XGBoost was not available).') : ''));
}
