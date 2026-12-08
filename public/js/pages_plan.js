// Pages: What-if (levers) and Savings (strategies). Both act on the FORECAST: the rest of this month, or a typical full month going forward.
import { h, nf, rm, kw, fmtHour, fmtDate } from './dom.js';
import { S, MODES, save, defaultFlexKw, defaultLevers, peakKwHistory } from './store.js';
import { applyLevers, applyDR, indoorProfile, outdoorTemp, monthlyBills } from './engine.js';
import { make, afterMount, ranges, COL } from './charts.js';
import { hooks, section, card, stat, callout, chartBox, seg, slider, simBadge } from './ui.js';

const H = 3.6e6, MNF = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ymLong = (key) => { const [y, m] = key.split('-').map(Number); return `${MNF[m - 1]} ${y}`; };
const hr24 = (v) => (v === 24 ? '12 AM' : fmtHour(v));
const P = { day: null, plan: null, pins: [] };
const upd = () => { save(); P.plan = null; hooks.rerender(); };

/** The planning window: the rest of this month (changes only from the next hour), or a typical full month (changes every day). */
function scopeOf(L, scope) {
  if (scope === 'typical') return { id: 'typical', label: `a typical ${ymLong(L.next.label)}`, short: ymLong(L.next.label), tl: L.next.tl, base: L.next.kw, pm: L.next.pm, md: L.next.md, from: 0, baseBill: L.next.bills, mdSoFar: NaN };
  return { id: 'rest', label: `the rest of ${ymLong(L.cur.label)}`, short: ymLong(L.cur.label), tl: L.cur.tl, base: L.cur.kw, pm: L.cur.pm, md: L.cur.md, from: L.cur.from, baseBill: L.cur.bills.projected, mdSoFar: L.cur.mdSoFar };
}
const scopeToggle = (sc) => seg([['rest', 'Rest of this month'], ['typical', 'A typical full month']], sc, (v) => { S.settings.scn.scope = v; P.day = null; upd(); });
const tz = (L) => L.tariff;
function chooseDay(sd, base) {                        // busiest forecast day inside the window
  const first = Math.floor(sd.from / 24), last = Math.min(sd.tl.nDays - 1, sd.id === 'rest' ? first + 7 : sd.tl.nDays - 1); const days = []; let best = first, bv = -1;
  for (let d = first; d <= last; d++) { days.push(d); for (let k = 0; k < 24; k++) { const j = d * 24 + k; if (sd.md[j] && base[j] > bv) { bv = base[j]; best = d; } } }
  return { days, best };
}
function mdNote(sd, bills1) {
  if (sd.id !== 'rest') return null;
  if (!isNaN(sd.mdSoFar) && sd.baseBill.mdKw <= sd.mdSoFar * (1 + (S.live.tariff.mdUplift || 0) / 100) + 1e-6) return `This month’s highest demand (${kw(sd.mdSoFar)}) has already happened and the forecast does not beat it — changes from now can only save energy cost. To see the peak-charge benefit, switch to “A typical full month” (what it would be worth from next month).`;
  return null;
}
const wxSrc = (tl, o) => ({ tmax: new Array(tl.nDays).fill(33), tmin: new Array(tl.nDays).fill(25) });

// ---------------------------------------------------------------- WHAT-IF
const INFO = {
  hvac: ['Aircond (chillers & AHUs)', 'Usually the biggest flexible load. Cutting it warms the room, and a sudden restart can cause a “snap-back” peak.'],
  light: ['Lighting', 'Dim or switch off lights in daylight areas, corridors and car parks. Little or no rebound.'],
  ev: ['EV chargers', 'Pause charging at peak and charge later. The energy is deferred, not lost.'],
  pump: ['Water pumps & storage', 'Fill storage tanks off-peak instead of pumping at peak. Deferred, not lost.'],
  equip: ['Non-essential equipment', 'Vending machines, display screens, printers, back-of-house. Mostly a straight cut.'],
};
const PRESETS = [
  ['Aircond off, 2–4 PM', { hvac: { on: true, cut: 100, start: 14, end: 16, backPct: 30, spread: 3 } }],
  ['Setpoint +2 °C, 2–6 PM', { hvac: { on: true, cut: 12, start: 14, end: 18, backPct: 30, spread: 4 } }],
  ['Pause EV charging at peak', { ev: { on: true } }],
  ['Dim lights + trim equipment', { light: { on: true }, equip: { on: true } }],
  ['Everything together', { hvac: { on: true, cut: 12, start: 14, end: 18, backPct: 30, spread: 4 }, light: { on: true }, ev: { on: true }, pump: { on: true }, equip: { on: true } }],
];
const summary = (L) => `${L.cut === 100 ? 'off' : L.cut + '% cut'} · ${fmtHour(L.start)}–${hr24(L.end)}${L.backPct ? ` · ${L.backPct}% comes back over ${L.spread} h` : ''}`;
const setScn = (patch) => { Object.assign(S.settings.scn, patch); upd(); };
const setLever = (id, patch) => { Object.assign(S.settings.scn.levers.find((l) => l.id === id), patch); upd(); };
const runLevers = (sd, levers, wk) => { const out = applyLevers(sd.base, sd.tl, levers, wk, sd.from).out; return { out, bill: monthlyBills(out, sd.tl, sd.pm, sd.md, S.live.tariff)[0] }; };
const comfortOpts = (o, hv) => ({ start: hv.start, end: hv.end, cutPct: hv.cut, setC: o.setC, tau: o.tau, perDeg: o.perDeg, weekdaysOnly: o.weekdaysOnly });

function bestPlan(sd, o, day) {
  const hv = o.levers.find((l) => l.id === 'hvac'), dur = hv.end - hv.start, wx = wxSrc(sd.tl, o); let best = null;
  for (let st = 6; st + dur <= 24; st++) for (let cut = 10; cut <= 100; cut += 10) for (let sp = 2; sp <= 6; sp++) {
    const nh = { ...hv, start: st, end: st + dur, cut, spread: sp }, T = indoorProfile(wx, sd.tl, day, comfortOpts(o, nh)), mx = Math.max(...T); if (mx > o.limitC + 1e-9) continue;
    const r = runLevers(sd, o.levers.map((l) => (l.id === 'hvac' ? nh : l)), o.weekdaysOnly), saving = sd.baseBill.total - r.bill.total;
    if (saving > (best ? best.saving : 0)) best = { start: st, end: st + dur, cut, spread: sp, saving, md: r.bill.mdKw, maxT: mx };
  }
  return best;
}

function leverCard(L, o) {
  const head = h('label', { class: 'lever-head' }, h('input', { type: 'checkbox', checked: L.on, onchange: (e) => setLever(L.id, { on: e.target.checked }) }), h('div', null, h('b', null, INFO[L.id][0]), h('span', { class: 'tiny' }, L.on ? summary(L) : INFO[L.id][1])));
  if (!L.on) return h('div', { class: 'lever' }, head);
  const body = h('div', { class: 'lever-body' }, h('p', { class: 'tiny', style: 'margin-bottom:10px' }, INFO[L.id][1]),
    h('div', { class: 'grid g2' }, slider({ label: 'From', min: 0, max: 23, value: L.start, fmt: fmtHour, onChange: (v) => setLever(L.id, { start: v, end: Math.max(L.end, v + 1) }) }), slider({ label: 'Until', min: 1, max: 24, value: L.end, fmt: hr24, onChange: (v) => setLever(L.id, { end: v, start: Math.min(L.start, v - 1) }) })),
    slider({ label: L.id === 'hvac' ? 'How much of the aircond do you cut?' : 'How much of this load do you cut or defer?', min: 0, max: 100, step: 5, value: L.cut, fmt: (v) => (v === 100 ? 'All' : v + '%'), onChange: (v) => setLever(L.id, { cut: v }) }),
    L.id === 'hvac' ? h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin:-4px 0 12px' }, [['Off', 100], ['+1 °C', o.perDeg], ['+2 °C', 2 * o.perDeg], ['+3 °C', 3 * o.perDeg]].map(([l, v]) => h('button', { class: 'chipbtn' + (L.cut === v ? ' accent' : ''), onclick: () => setLever('hvac', { cut: v }) }, l))) : null,
    h('div', { class: 'grid g2' }, slider({ label: 'Share of the whole building’s load', min: 1, max: 80, value: L.share, fmt: (v) => v + '%', onChange: (v) => setLever(L.id, { share: v }), hint: 'An assumption — use sub-meter data if you have it.' }),
      slider({ label: 'How much of the energy comes back later?', min: 0, max: 100, step: 5, value: L.backPct, fmt: (v) => v + '%', onChange: (v) => setLever(L.id, { backPct: v }) })),
    L.backPct > 0 ? slider({ label: 'Spread the comeback over', min: 1, max: 8, value: L.spread, fmt: (v) => `${v} h`, onChange: (v) => setLever(L.id, { spread: v }), hint: 'A sudden restart makes everything run flat out at once — a new peak.' }) : null);
  return h('div', { class: 'lever on' }, head, body);
}

export function pageWhatIf() {
  const L = S.live, o = S.settings.scn, t = L.tariff, sd = scopeOf(L, o.scope), levers = o.levers, active = levers.filter((l) => l.on), hv = active.find((l) => l.id === 'hvac');
  const { days, best } = chooseDay(sd, sd.base); if (P.day == null || !days.includes(P.day)) P.day = best; const day = P.day, a0 = day * 24;
  const base = sd.baseBill, { out, bill } = runLevers(sd, levers, o.weekdaysOnly), saving = base.total - bill.total, mdDelta = bill.mdKw - base.mdKw, kwhDelta = bill.kwh - base.kwh;
  const noBack = runLevers(sd, levers.map((l) => ({ ...l, backPct: 0 })), o.weekdaysOnly).bill, rebound = mdDelta > 1 && noBack.mdKw < base.mdKw + 1e-6, sumShare = active.reduce((a, l) => a + l.share, 0);
  const dayApplies = !(o.weekdaysOnly && sd.tl.dow[a0] >= 5), touches = !t.mdPeakOnly || active.some((l) => l.start < t.peakEnd && l.end > t.peakStart), wx = wxSrc(sd.tl, o);
  let T = null, Tmax = NaN, Tpk = 0, over = 0; if (hv) { T = indoorProfile(wx, sd.tl, day, comfortOpts(o, hv)); Tmax = Math.max(...T); Tpk = T.indexOf(Tmax); over = T.filter((v) => v > o.limitC + 1e-9).length; }
  const presets = h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, PRESETS.map(([lb, patch]) => h('button', { class: 'chipbtn', onclick: () => setScn({ levers: defaultLevers().map((x) => ({ ...x, on: false, ...(patch[x.id] || {}) })) }) }, lb)));
  const shares = S.mode === MODES.demo && S.data.loadShares ? S.data.loadShares : null;
  const controls = h('div', null, card('', h('div', { class: 'label' }, 'What are you planning for?'), h('div', { style: 'margin:10px 0 4px' }, scopeToggle(o.scope)), h('p', { class: 'tiny', style: 'margin-top:6px' }, o.scope === 'rest' ? 'Changes start from the next hour, on top of what has already been measured this month.' : 'What it would be worth if you did this every day for a whole month, from GridCast’s typical week for your building.'),
      h('div', { class: 'label', style: 'margin-top:14px' }, 'Start from a scenario'), h('div', { style: 'margin:10px 0 4px' }, presets),
      h('div', { class: 'field', style: 'margin:14px 0 0' }, h('span', null, 'Which days?'), seg([['wk', 'Weekdays'], ['all', 'Every day']], o.weekdaysOnly ? 'wk' : 'all', (v) => setScn({ weekdaysOnly: v === 'wk' })))),
    h('div', { class: 'sec', style: 'margin:22px 0 10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap' }, h('div', { class: 'hand' }, 'switch on the levers you can really pull'),
      shares ? h('button', { class: 'chipbtn', title: 'Measured in the Bangkok office demo building', onclick: () => setScn({ levers: levers.map((l) => (l.id === 'hvac' ? { ...l, share: Math.round(shares.ac_kw) } : l.id === 'light' ? { ...l, share: Math.round(shares.light_kw) } : l)) }) }, `Use this building’s measured shares (AC ${Math.round(shares.ac_kw)}%, lights ${Math.round(shares.light_kw)}%)`) : null),
    levers.map((l) => leverCard(l, o)), sumShare > 90 ? h('p', { class: 'bad', style: 'margin:6px 0 10px' }, `The active levers add up to ${sumShare}% of the building’s load — that is unrealistic. Lower their shares.`) : null,
    h('details', { class: 'fold' }, h('summary', null, 'Room-temperature assumptions (aircond)'), h('div', { class: 'grid g2' },
      slider({ label: 'Aircond setpoint', min: 22, max: 26, value: o.setC, fmt: (v) => v + ' °C', onChange: (v) => setScn({ setC: v }) }), slider({ label: 'Comfort limit', min: 25, max: 29, value: o.limitC, fmt: (v) => v + ' °C', onChange: (v) => setScn({ limitC: v }) }),
      slider({ label: '% cooling cut per +1 °C setpoint', min: 3, max: 12, value: o.perDeg, fmt: (v) => v + '%', onChange: (v) => setScn({ perDeg: v }), hint: 'Rule of thumb, not measured. Change it to match your building.' }), h('div', null)),
      h('div', { class: 'field' }, h('span', null, 'How quickly does the building warm up?'), seg([[3, 'Light glass tower'], [6, 'Typical'], [10, 'Heavy concrete']], o.tau, (v) => setScn({ tau: v })), h('small', null, 'The room model assumes a typical Malaysian day: 25–33 °C outdoors.'))));
  const plan = P.plan;
  const planCard = card('lilac tilt2', h('h3', null, 'Not sure? Let GridCast tune the aircond'), h('p', { class: 'tiny', style: 'margin:4px 0 12px' }, hv ? `Keeps the aircond window ${hv.end - hv.start} h long and tries every start time, depth and restart speed. Only plans that keep the room under ${o.limitC} °C on the day shown are kept.` : 'Switch on the aircond lever first.'),
    hv ? h('button', { class: 'btn small', onclick: () => { P.plan = bestPlan(sd, o, day) || 'none'; hooks.rerender(); } }, '✨ Find the best aircond plan') : null,
    plan === 'none' ? h('p', { style: 'margin-top:12px' }, 'No aircond plan of that length stays under your comfort limit and saves money.') : plan ? h('div', { style: 'margin-top:14px' },
      h('p', { style: 'font-size:16px' }, plan.cut === 100 ? 'Turn the aircond ' : `Cut the aircond by ${plan.cut}% `, plan.cut === 100 ? h('b', null, 'off') : null, ' from ', h('b', null, fmtHour(plan.start)), ' to ', h('b', null, hr24(plan.end)), ', restarting over ', h('b', null, `${plan.spread} h`), '.'),
      h('p', { class: 'muted', style: 'margin-top:4px' }, `Saves about ${rm(plan.saving)} (${sd.label}) · peak ${kw(plan.md)} · room peaks at ${nf(plan.maxT, 1)} °C.`),
      h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn small', onclick: () => setLever('hvac', { start: plan.start, end: plan.end, cut: plan.cut, spread: plan.spread }) }, 'Apply this plan'))) : null);
  const tips = card('sky', h('h3', null, 'How to read this'), h('ul', { style: 'padding-left:18px;margin:8px 0 0;display:grid;gap:7px;font-size:14.5px' }, ['This is a forecast: it shows what would happen over the coming days or weeks, not what already happened.', 'The peak charge is set by ONE half-hour a month — cutting that hour matters far more than trimming energy overall.', 'Cutting a load and getting the energy back right after can create a new, higher peak.', 'Deferrable loads (EV chargers, pumps with storage) are the safest levers.'].map((x) => h('li', null, x))));
  const good = saving > 0.5, tone = good ? (over ? 'watch' : 'ok') : 'alert', sticker = !good ? 'Costs you money' : over ? 'Saves, but too warm' : 'Good trade';
  const res = h('div', { class: 'grid g4' }, h('div', { class: 'card ' + (good ? 'sky' : 'peach') }, h('div', { class: 'label' }, `Bill · ${sd.short}`), h('div', { class: 'stat-big' }, (saving >= 0 ? '− ' : '+ ') + rm(Math.abs(saving))), h('div', { class: 'stat-sub' }, `${rm(base.total)} → ${rm(bill.total)}`)),
    stat('Peak charge level', kw(bill.mdKw), mdDelta === 0 ? 'unchanged' : h('span', { class: mdDelta < 0 ? 'good' : 'bad' }, `${mdDelta < 0 ? '▼' : '▲'} ${kw(Math.abs(mdDelta))} vs ${kw(base.mdKw)}`)),
    stat('Energy used', `${nf(Math.abs(kwhDelta))} kWh`, kwhDelta <= 0 ? h('span', { class: 'good' }, `less than before (${nf(Math.abs(kwhDelta / base.kwh) * 100, 1)}%)`) : h('span', { class: 'bad' }, 'more than before')),
    hv ? h('div', { class: 'card ' + (over ? 'peach' : 'lilac') }, h('div', { class: 'label' }, 'Warmest the room gets'), h('div', { class: 'stat-big' }, `${nf(Tmax, 1)} °C`), h('div', { class: 'stat-sub' }, dayApplies ? (Tmax <= o.setC + 0.05 ? 'stays at setpoint' : `around ${fmtHour(Tpk + 1)}${over ? ` · ${over} h over your ${o.limitC} °C limit` : ' · within your limit'}`) : 'selected day is not affected')) : stat('Room temperature', '—', 'Aircond lever is off.', 'lilac'));
  const bits = []; if (!active.length) bits.push('Switch on at least one lever to see what it would do.');
  const note = mdNote(sd); if (note && active.length) bits.push(note);
  if (active.length && !touches) bits.push(`None of your windows overlaps the period your peak charge is measured (${fmtHour(t.peakStart)}–${fmtHour(t.peakEnd)}), so this can only save energy.`);
  if (rebound) bits.push(`<b>Rebound warning:</b> the energy that comes back afterwards pushes the highest peak up by <b>${kw(mdDelta)}</b>. Spread the comeback over more hours, or defer it to after the peak period.`); else if (good && mdDelta < -1) bits.push(`The projected peak drops by <b>${kw(-mdDelta)}</b>, worth about <b>${rm(-mdDelta * (t.capacity + t.network) * (1 + (t.otherPct || 0) / 100) * (1 + (t.mdUplift || 0) / 100))}</b> in peak charge.`);
  if (over) bits.push(`The room reaches about <b>${nf(Tmax, 1)} °C</b> — ${over} hour${over > 1 ? 's' : ''} above your ${o.limitC} °C comfort limit. Try a shallower cut over a longer window.`); else if (good && hv && dayApplies) bits.push('The room stays within your comfort limit.');
  const verdict = h('div', { class: 'card', style: 'margin-top:20px' }, active.length ? h('span', { class: 'sticker ' + tone, style: 'margin-bottom:12px' }, sticker) : null, h('p', { style: 'margin-top:8px;font-size:16.5px;line-height:1.6', html: bits.join(' ') }));
  let where = null; if (active.length > 1) { const rows = active.map((l) => { const b = runLevers(sd, levers.map((x) => ({ ...x, on: x.id === l.id })), o.weekdaysOnly).bill; return { l, save: base.total - b.total, md: b.mdKw - base.mdKw }; });
    where = card('', h('h3', null, 'Where it comes from'), h('p', { class: 'tiny', style: 'margin:4px 0 8px' }, 'Each lever on its own — they don’t simply add up, because only the highest half-hour sets the peak charge.'), h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Lever', 'Plan', 'Bill change', 'Peak change'].map((x, k) => h('th', { class: k > 1 ? 'r' : '' }, x)))), h('tbody', null, rows.map(({ l, save: sv, md }) => h('tr', null, h('td', null, INFO[l.id][0]), h('td', null, summary(l)), h('td', { class: 'r ' + (sv >= 0 ? 'good' : 'bad') }, (sv >= 0 ? '− ' : '+ ') + rm(Math.abs(sv))), h('td', { class: 'r' }, (md > 0 ? '+' : '') + nf(md) + ' kW')))))); }
  const lb = Array.from({ length: 24 }, (_, k) => fmtHour(k).replace('\u00A0', ' ')), cA = chartBox(), cB = chartBox('short'), win = dayApplies ? active.map((l) => [l.start, l.end - 1]) : [];
  afterMount(() => {
    make(cA.canvas, 'line', { labels: lb, datasets: [{ label: 'Forecast, no change', data: Array.from({ length: 24 }, (_, k) => Math.round(sd.base[a0 + k])), borderColor: COL.ink, borderWidth: 3, pointRadius: 0, tension: .3 }, { label: 'After your scenario', data: Array.from({ length: 24 }, (_, k) => Math.round(out[a0 + k])), borderColor: COL.ok, backgroundColor: 'rgba(31,163,138,.13)', fill: 0, borderWidth: 3.4, pointRadius: 0, tension: .3 }] },
      { plugins: { peakBands: { ranges: ranges(sd.pm, a0, a0 + 24), label: 'peak hours' }, windowBand: { ranges: win, label: 'your change' } }, scales: { y: { title: { display: true, text: 'kW' } } } });
    if (T) make(cB.canvas, 'line', { labels: lb, datasets: [{ label: 'Indoor (estimate)', data: T.map((v) => +v.toFixed(2)), borderColor: over ? COL.alert : COL.orangeDeep, borderWidth: 3.2, pointRadius: 0, tension: .3 }, { label: 'Outdoor (typical Malaysia)', data: Array.from({ length: 24 }, (_, k) => +outdoorTemp(wx, day, k + 0.5).toFixed(1)), borderColor: COL.sky, borderWidth: 2, borderDash: [5, 4], pointRadius: 0, tension: .3 }] },
      { plugins: { hline: { y: o.limitC, label: 'comfort limit', color: COL.purple }, windowBand: { ranges: hv && dayApplies ? [[hv.start, hv.end - 1]] : [] } }, scales: { y: { title: { display: true, text: '°C' }, suggestedMin: o.setC - 1 } } });
  });
  const daySel = h('label', { class: 'field', style: 'max-width:260px' }, h('span', null, 'Show day'), h('select', { class: 'sel', onchange: (e) => { P.day = +e.target.value; hooks.rerender(); } }, days.map((d) => h('option', { value: d, selected: d === day }, fmtDate(sd.tl.startMs + d * 864e5, true)))));
  const label = active.length ? active.map((l) => `${INFO[l.id][0].split(' (')[0].split(' &')[0]} ${l.cut === 100 ? 'off' : l.cut + '%'} ${fmtHour(l.start)}–${hr24(l.end)}`).join(' + ') : 'nothing';
  const pin = () => { if (P.pins.length >= 5) P.pins.shift(); P.pins.push({ label, scope: sd.short, saving, md: bill.mdKw, maxT: Tmax, over }); hooks.rerender(); };
  const pins = card('', h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap' }, h('h3', null, 'Compare scenarios side by side'), h('button', { class: 'btn ghost small', onclick: pin }, '📌 Pin this scenario')),
    P.pins.length ? h('div', { style: 'overflow-x:auto;margin-top:10px' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Scenario', 'For', 'Bill change', 'Peak (kW)', 'Warmest room', ''].map((x, k) => h('th', { class: k > 1 && k < 5 ? 'r' : '' }, x)))), h('tbody', null, P.pins.map((p, k) => h('tr', null, h('td', null, p.label), h('td', null, p.scope), h('td', { class: 'r ' + (p.saving > 0 ? 'good' : 'bad') }, (p.saving >= 0 ? '− ' : '+ ') + rm(Math.abs(p.saving))), h('td', { class: 'r' }, nf(p.md)), h('td', { class: 'r ' + (p.over ? 'bad' : '') }, isNaN(p.maxT) ? '—' : nf(p.maxT, 1) + ' °C'), h('td', null, h('button', { class: 'chipbtn', onclick: () => { P.pins.splice(k, 1); hooks.rerender(); } }, 'remove')))))))
      : h('p', { class: 'tiny', style: 'margin-top:8px' }, 'Set up a scenario, press “Pin”, change it, pin again — and compare them here.'));
  return h('div', null, section('What-if studio', 'Pick the loads you could change and see what would happen to the bill, the peak charge and the room temperature — over the days and weeks ahead.', S.mode === MODES.demo ? simBadge() : null),
    h('div', { class: 'grid g-wide', style: 'align-items:start' }, controls, h('div', { style: 'display:grid;gap:20px' }, planCard, tips)), section('What changes', `${label} — ${sd.label}`), res, verdict, where ? h('div', { style: 'margin-top:20px' }, where) : null,
    section('That day, hour by hour', 'Purple bands = your changes. Orange band = hours your peak charge is measured.'), daySel, h('div', { class: 'grid ' + (T ? 'g-wide' : '') }, card('', h('h3', null, 'Building demand (forecast)'), cA.box), T ? card('', h('h3', null, 'Room temperature (indicative)'), cB.box) : null),
    h('p', { class: 'tiny', style: 'margin:12px 0 18px' }, 'Assumptions: each lever is a fixed share of building load; only the aircond has a room-temperature model — a simple one-room warm-up estimate, not a simulation of your building. Treat comfort numbers as a guide.'), pins);
}

// ---------------------------------------------------------------- SAVINGS
const STRATS = { shift: ['Shift to quiet hours', 'Move flexible usage out of the busy hours into the quiet ones. Energy is kept — just moved.', 'shift'], curtail: ['Switch off for a while', 'Pause non-essential equipment during your busiest hours. Energy is saved, comfort may dip.', 'curtail'], cap: ['Stay under a limit', 'Hold demand under a ceiling just below the month’s peak and push the rest into quiet hours.', 'cap'] };
export function pageSavings() {
  const L = S.live, s = S.settings, t = L.tariff, sd = scopeOf(L, s.scn.scope), maxFlex = Math.max(10, Math.round((peakKwHistory() * 0.5) / 10) * 10), flex = Math.min(s.flexKw || defaultFlexKw(), maxFlex);
  const set = (k, v) => { s[k] = v; upd(); };
  const run = (key) => { const { out } = applyDR(sd.base, sd.tl, sd.pm, sd.md, STRATS[key][2], { flexKw: flex, flexHours: s.flexHours, reboundPct: s.reboundPct, capPct: s.capPct }, sd.from); return { out, bill: monthlyBills(out, sd.tl, sd.pm, sd.md, t)[0] }; };
  const cur = run(s.strategy), base = sd.baseBill, saving = base.total - cur.bill.total, pct = base.total ? (saving / base.total) * 100 : 0;
  const picks = h('div', { class: 'picks' }, Object.entries(STRATS).map(([k, [nm, desc]]) => h('button', { class: 'pick' + (k === s.strategy ? ' on' : ''), onclick: () => set('strategy', k) }, h('b', null, nm), h('span', null, desc))));
  const controls = h('div', { class: 'grid g2', style: 'margin-top:18px' }, slider({ label: 'How much power can you move or switch off?', min: 0, max: maxFlex, step: 10, value: flex, fmt: (v) => kw(v), onChange: (v) => set('flexKw', v), hint: 'Chillers on a timer, water pumps, EV chargers, back-of-house equipment.' }), slider({ label: 'For how many hours a day?', min: 1, max: 8, value: s.flexHours, fmt: (v) => `${v} h`, onChange: (v) => set('flexHours', v) }));
  const more = h('details', { class: 'fold' }, h('summary', null, 'More options'), h('div', { class: 'grid g2' }, slider({ label: 'Extra energy when catching up', min: 0, max: 20, value: s.reboundPct, fmt: (v) => v + '%', onChange: (v) => set('reboundPct', v) }), slider({ label: '“Stay under a limit”: how far below the peak?', min: 1, max: 30, value: s.capPct, fmt: (v) => v + '%', onChange: (v) => set('capPct', v) })));
  const note = mdNote(sd, cur.bill);
  const result = saving > 0.5 ? h('div', { class: 'saving' }, h('div', { class: 'label' }, `You could save over ${sd.label}`), h('div', { class: 'big' }, rm(saving), h('small', { style: 'font-size:22px;margin-left:10px;color:#0D7A67' }, `${nf(pct, 1)}%`)), h('p', { style: 'margin-top:10px;font-size:16px' }, 'Peak ', h('b', null, kw(base.mdKw)), ' → ', h('b', null, kw(cur.bill.mdKw)), ' · bill ', h('b', null, rm(base.total)), ' → ', h('b', null, rm(cur.bill.total)), '.'), note ? h('p', { class: 'tiny', style: 'margin-top:8px' }, note) : null)
    : card('peach', h('h3', null, 'No saving with these settings'), h('p', null, note || 'These settings do not lower the highest peak, and the peak charge only moves when the highest one does. Try more power, more hours, or “Stay under a limit”.'));
  const { days, best } = chooseDay(sd, sd.base); if (P.day == null || !days.includes(P.day)) P.day = best; const day = P.day, a0 = day * 24, cb = chartBox(), comp = Object.keys(STRATS).map((k) => ({ k, nm: STRATS[k][0], save: base.total - run(k).bill.total })), cc = chartBox('short');
  afterMount(() => {
    make(cb.canvas, 'line', { labels: Array.from({ length: 24 }, (_, k) => fmtHour(k).replace('\u00A0', ' ')), datasets: [{ label: 'Forecast, no change', data: Array.from({ length: 24 }, (_, k) => Math.round(sd.base[a0 + k])), borderColor: COL.ink, borderWidth: 3, pointRadius: 0, tension: .35 }, { label: 'After the plan', data: Array.from({ length: 24 }, (_, k) => Math.round(cur.out[a0 + k])), borderColor: COL.ok, backgroundColor: 'rgba(31,163,138,.14)', borderWidth: 3.4, pointRadius: 0, tension: .35 }] }, { plugins: { peakBands: { ranges: ranges(sd.pm, a0, a0 + 24), label: 'peak hours' } }, scales: { y: { title: { display: true, text: 'kW' } } } });
    make(cc.canvas, 'bar', { labels: comp.map((x) => x.nm), datasets: [{ label: 'Saving (RM)', data: comp.map((x) => Math.round(x.save)), backgroundColor: comp.map((x) => (x.k === s.strategy ? COL.orange : COL.sky)), borderRadius: 8 }] }, { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { title: { display: true, text: `RM saved over ${sd.label}` }, beginAtZero: true }, y: { grid: { display: false } } } });
  });
  const daySel = h('label', { class: 'field', style: 'max-width:260px' }, h('span', null, 'Show day'), h('select', { class: 'sel', onchange: (e) => { P.day = +e.target.value; hooks.rerender(); } }, days.map((d) => h('option', { value: d, selected: d === day }, fmtDate(sd.tl.startMs + d * 864e5, true)))));
  return h('div', null, section('Plan your savings', 'Try a way to save and see what it would do to the bill. Nothing is switched automatically — you decide.', S.mode === MODES.demo ? simBadge() : null),
    h('div', { style: 'margin:6px 0 14px' }, scopeToggle(s.scn.scope)), h('div', { class: 'sec', style: 'margin-top:12px' }, h('div', { class: 'hand' }, 'step 1 — pick a way to save')), picks, h('div', { class: 'sec', style: 'margin-top:22px' }, h('div', { class: 'hand' }, 'step 2 — how much can you flex?')), controls, more,
    h('div', { class: 'sec', style: 'margin-top:22px' }, h('div', { class: 'hand' }, 'step 3 — what it’s worth')), result,
    section('What a busy day looks like', 'The plan is made from the forecast. How well it works depends on how close the forecast is (see the Forecast page).'), daySel, card('', cb.box), section('Which way saves most?', `Using your power and hours settings, over ${sd.label}.`), card('', cc.box));
}
