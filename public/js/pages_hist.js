// Pages: Usage (your history) and Bills (this month so far + projection, past months, tariff comparison)
import { h, nf, rm, kw, fmtHour, fmtDate } from './dom.js';
import { S, MODES } from './store.js';
import { makeTimeline, peakMask, mdMaskFor, monthlyBills, TARIFF_PRESETS } from './engine.js';
import { make, afterMount, COL } from './charts.js';
import { hooks, section, card, stat, callout, chartBox, seg, csvDownload, simBadge } from './ui.js';

const H = 3.6e6, MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MNF = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ym = (key) => { const [y, m] = key.split('-').map(Number); return { y, m: m - 1, short: `${MN[m - 1]} ${String(y).slice(2)}`, long: `${MNF[m - 1]} ${y}` }; };
const U = { month: null, view: 'day', day: null };

/** The observed history as a midnight-aligned timeline + kW array (NaN where unknown). */
function history() {
  const O = S.O, y = S.data.y, d0 = Math.floor(S.data.startMs / 864e5) * 864e5, off = Math.round((S.data.startMs - d0) / H), nDays = Math.ceil((off + O + 1) / 24), tl = makeTimeline(d0, nDays), kwH = new Float64Array(tl.N).fill(NaN);
  for (let i = 0; i <= O; i++) kwH[off + i] = y[i];
  return { tl, kw: kwH, off };
}
const tariffOf = () => ({ ...S.settings.tariff, offDates: S.settings.holidays, mdUplift: S.settings.mdUplift });

// ---------------------------------------------------------------- USAGE
export function pageUsage() {
  const { tl, kw: k } = history(), t = tariffOf(), pm = peakMask(tl, t), md = mdMaskFor(tl, t, pm);
  if (U.month == null || U.month >= tl.nMonths) U.month = tl.nMonths - 1; const m = U.month, s0 = tl.monthStartDay[m], nd = tl.daysInMonth[m];
  const days = []; for (let d = s0; d < s0 + nd; d++) { let c = 0; for (let j = 0; j < 24; j++) if (k[d * 24 + j] === k[d * 24 + j]) c++; if (c >= 12) days.push(d); }
  if (!days.length) return h('div', null, section('Your usage'), card('', h('p', null, 'No readings in this month yet.')));
  if (U.day == null || !days.includes(U.day)) U.day = days[days.length - 1];
  const mSel = h('select', { class: 'sel', onchange: (e) => { U.month = +e.target.value; U.day = null; hooks.rerender(); } }, Array.from({ length: tl.nMonths }, (_, i) => h('option', { value: i, selected: i === m }, ym(tl.monthKey[i]).long)));
  const controls = h('div', { style: 'display:flex;gap:18px;flex-wrap:wrap;align-items:flex-end;margin-bottom:6px' }, h('label', { class: 'field', style: 'margin:0;max-width:240px' }, h('span', null, 'Month'), mSel),
    h('div', null, h('div', { class: 'tiny', style: 'font-weight:700;margin-bottom:4px' }, 'View'), seg([['day', 'By hour'], ['month', 'By day']], U.view, (v) => { U.view = v; hooks.rerender(); })),
    U.view === 'day' ? h('label', { class: 'field', style: 'margin:0;max-width:220px' }, h('span', null, 'Day'), h('select', { class: 'sel', onchange: (e) => { U.day = +e.target.value; hooks.rerender(); } }, days.map((d) => h('option', { value: d, selected: d === U.day }, fmtDate(tl.startMs + d * 864e5, true))))) : null);
  let body;
  if (U.view === 'day') {
    const a0 = U.day * 24, a = Array.from({ length: 24 }, (_, j) => k[a0 + j]), valid = a.filter((v) => v === v), tot = valid.reduce((x, y) => x + y, 0), pk = a.indexOf(Math.max(...valid)), lo = a.indexOf(Math.min(...valid));
    let peakKwh = 0; for (let j = 0; j < 24; j++) if (pm[a0 + j] && a[j] === a[j]) peakKwh += a[j];
    const { box, canvas } = chartBox('tall'); afterMount(() => make(canvas, 'bar', { labels: Array.from({ length: 24 }, (_, j) => fmtHour(j).replace('\u00A0', ' ')), datasets: [{ label: 'Used', data: a.map((v) => (v === v ? Math.round(v) : null)), backgroundColor: a.map((_, j) => (pm[a0 + j] ? COL.orange : COL.sky)), borderRadius: 7, borderSkipped: false }] }, { plugins: { legend: { display: false } }, scales: { y: { title: { display: true, text: 'kW' }, beginAtZero: true } } }));
    body = h('div', null, h('div', { class: 'grid g3' }, stat('Energy used', `${nf(tot)} kWh`, `${nf(tot ? (peakKwh / tot) * 100 : 0)}% during peak-rate hours`), stat('Highest demand', kw(a[pk]), `around ${fmtHour(pk)}`, 'peach'), stat('Lowest demand', kw(a[lo]), `around ${fmtHour(lo)}`, 'sky')),
      section('Hour by hour', 'Amber bars are peak-rate hours, teal-grey bars are off-peak.'), card('', box));
  } else {
    const kwh = [], peaks = []; for (const d of days) { let e = 0, mx = 0; for (let j = 0; j < 24; j++) { const v = k[d * 24 + j]; if (v === v) { e += v; if (md[d * 24 + j] && v > mx) mx = v; } } kwh.push(e); peaks.push(mx); }
    const tot = kwh.reduce((x, y) => x + y, 0), top = kwh.indexOf(Math.max(...kwh)), { box, canvas } = chartBox();
    afterMount(() => make(canvas, 'bar', { labels: days.map((d) => String(d - s0 + 1)), datasets: [{ label: 'Energy per day (kWh)', data: kwh.map(Math.round), backgroundColor: kwh.map((_, i) => (i === top ? COL.orange : COL.tealLight)), borderRadius: 7, borderSkipped: false }] }, { plugins: { legend: { display: false } }, scales: { y: { title: { display: true, text: 'kWh' }, beginAtZero: true } } }));
    body = h('div', null, h('div', { class: 'grid g3' }, stat('Energy used', `${nf(tot)} kWh`, `${days.length} days with data`), stat('Average per day', `${nf(tot / days.length)} kWh`, ''), stat('Highest demand', kw(Math.max(...peaks)), `on day ${days[peaks.indexOf(Math.max(...peaks))] - s0 + 1}`, 'peach')),
      section('Day by day', 'One bar per day; the amber bar is the busiest.'), card('', box));
  }
  return h('div', null, section('Your usage', 'What your building has actually used.', S.mode === MODES.demo ? simBadge() : null), controls, body);
}

// ---------------------------------------------------------------- BILLS
export function pageBills() {
  const L = S.live, t = L.tariff, c = L.cur, P = c.bills.projected, D = c.bills.toDate, label = ym(c.label);
  const money = [['Energy', P.energy + P.afa, COL.sky], ['Peak charge', P.md, COL.orange], ['Fixed + other', P.retail + P.other, '#CFC6B0']];
  const hero = h('div', { class: 'hero' }, h('div', { class: 'label' }, `${label.long} · projected bill`), h('div', { class: 'hero-num', style: 'font-size:clamp(54px,7vw,84px)' }, rm(P.total)),
    h('span', { class: 'sticker info' }, `${rm(D.total)} so far`), h('p', { class: 'msg', html: `<b>${nf((P.md / P.total) * 100)}%</b> of this bill is the <b>peak charge</b>, set by your single highest half-hour of the month — ${isNaN(c.mdSoFar) ? 'not yet reached' : `<b>${kw(c.mdSoFar)}</b> so far, projected <b>${kw(P.mdKw)}</b>`}.` }));
  const bar = card('', h('h3', null, 'Where the money goes (projected)'), h('div', { class: 'moneybar' }, money.map(([, v, col]) => h('span', { style: `width:${Math.max((v / P.total) * 100, 0.5)}%;background:${col}` }))), h('div', { class: 'legend' }, money.map(([l, v, col]) => h('span', null, h('i', { style: `background:${col}` }), `${l} ${rm(v)}`))),
    h('div', { style: 'margin-top:12px' }, callout('Built from: readings so far + GridCast’s 7-day forecast + your typical week for the remaining days. ', S.validation && S.validation.live ? `In tests from the 12th of each month, this projection was within about ${nf(S.validation.live.mid_month.mean_abs_bill_error_pct, 0)}% of the real bill on average.` : '')));
  const lines = [], Ln = (n, sub, v) => lines.push(h('div', { class: 'line' }, h('div', null, n, sub ? h('small', null, sub) : null), h('b', null, rm(v))));
  if (t.energyPeak !== t.energyOff) { Ln('Peak-hour energy', `${nf(P.peakKwh)} kWh × ${nf(t.energyPeak * 100, 2)} sen`, P.peakKwh * t.energyPeak); Ln('Off-peak energy', `${nf(P.offKwh)} kWh × ${nf(t.energyOff * 100, 2)} sen`, P.offKwh * t.energyOff); } else Ln('Energy', `${nf(P.kwh)} kWh × ${nf(t.energyPeak * 100, 2)} sen`, P.energy);
  if (t.afaSen) Ln('Fuel adjustment (AFA)', `${nf(t.afaSen, 2)} sen/kWh`, P.afa); Ln('Capacity charge', `${nf(P.mdKw)} kW × RM ${nf(t.capacity, 2)}`, P.capacity); if (t.network) Ln('Network charge', `${nf(P.mdKw)} kW × RM ${nf(t.network, 2)}`, P.network); if (t.retail) Ln('Retail charge', 'fixed monthly', P.retail); if (t.otherPct) Ln('Other charges', `${nf(t.otherPct, 1)}% on top`, P.other);
  const items = card('', h('h3', null, `Projected bill — ${label.long}`), h('div', null, lines), h('div', { class: 'line total' }, h('span', null, 'Total'), h('span', null, rm(P.total))), h('p', { class: 'tiny', style: 'margin-top:10px' }, 'Estimate from your tariff settings. A real TNB bill may add items such as KWTBB or service tax. TNB measures the peak as the highest 30-minute average' + (S.settings.mdUplift ? `; your setting adds ${nf(S.settings.mdUplift, 1)}%.` : '; hourly data under-reads it, so real peaks are somewhat higher — set an uplift on the Setup page.')));
  // tariff comparison on the projected month
  const rows = Object.values(TARIFF_PRESETS).map((p) => { const tt = { ...p, offDates: t.offDates, mdUplift: t.mdUplift, otherPct: t.otherPct, afaSen: p.id.includes('legacy') ? 0 : (t.afaSen || p.afaSen) }, pm = peakMask(c.tl, tt), md = mdMaskFor(c.tl, tt, pm); return { p, b: monthlyBills(c.kw, c.tl, pm, md, tt)[0] }; });
  const rp4 = rows.filter((r) => !r.p.id.includes('legacy')), best = rp4.reduce((a, r) => (r.b.total < a.b.total ? r : a), rp4[0]);
  const cmp = card('', h('h3', null, 'Which tariff fits this building best?'), h('p', { class: 'tiny', style: 'margin-bottom:8px' }, `Same projected demand for ${label.long}, priced under each tariff.`),
    h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Tariff', 'Energy', 'Peak charge', 'Total'].map((x, k) => h('th', { class: k ? 'r' : '' }, x)))), h('tbody', null, rows.map(({ p, b }) => h('tr', { class: (p.id === best.p.id ? 'best ' : '') + (p.id === t.id ? 'on' : '') }, h('td', null, p.name, p.id === t.id ? ' ← yours' : '', p.id === best.p.id ? ' ★ cheapest now' : ''), h('td', { class: 'r' }, rm(b.energy + b.afa)), h('td', { class: 'r' }, rm(b.md)), h('td', { class: 'r' }, rm(b.total)))))));
  // past months from the history
  const { tl, kw: k } = history(), past = [];
  const tH = tariffOf(), pmH = peakMask(tl, tH), mdH = mdMaskFor(tl, tH, pmH), all = monthlyBills(Float64Array.from(k, (v) => (v === v ? v : 0)), tl, pmH, mdH, tH);
  for (let g = 0; g < tl.nMonths; g++) { const s0 = tl.monthStartDay[g] * 24, n = tl.daysInMonth[g] * 24; let c2 = 0; for (let i = s0; i < s0 + n; i++) if (k[i] === k[i]) c2++; if (c2 / n >= 0.95 && g < tl.nMonths - 1 || (g === tl.nMonths - 1 && tl.monthKey[g] !== c.label && c2 / n >= 0.95)) past.push({ g, key: tl.monthKey[g], b: all[g], cover: c2 / n }); }
  let histCard = null;
  if (past.length) {
    const { box, canvas } = chartBox();
    afterMount(() => make(canvas, 'bar', { labels: past.map((x) => ym(x.key).short), datasets: [{ label: 'Energy + fuel adj.', data: past.map((x) => Math.round(x.b.energy + x.b.afa)), backgroundColor: COL.sky, stack: 's', borderRadius: 4 }, { label: 'Peak charge', data: past.map((x) => Math.round(x.b.md)), backgroundColor: COL.orange, stack: 's', borderRadius: 4 }, { label: 'Fixed + other', data: past.map((x) => Math.round(x.b.retail + x.b.other)), backgroundColor: '#CFC6B0', stack: 's', borderRadius: 4 }] }, { scales: { x: { stacked: true }, y: { stacked: true, title: { display: true, text: 'RM' } } } }));
    const dl = () => csvDownload('gridcast_past_bills.csv', [['Month', 'kWh', 'Highest demand kW', 'Energy RM', 'Peak charge RM', 'Total RM'], ...past.map((x) => [ym(x.key).long, x.b.kwh, x.b.mdKw, x.b.energy + x.b.afa, x.b.md, x.b.total])]);
    histCard = h('div', null, section('Past months', 'Calculated from your meter data under your current tariff settings (months with at least 95% of readings).'), card('', box), h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn ghost small', onclick: dl }, 'Download as CSV')));
  }
  return h('div', null, section('Your bill', 'This month so far, and where it is heading.', S.mode === MODES.demo ? simBadge() : null), h('div', { class: 'grid g-hero', style: 'margin-top:12px' }, hero, bar), section('The itemised projection'), h('div', { class: 'grid g2' }, items, cmp), histCard);
}
