// Shared UI building blocks for the pages.
import { h, nf } from './dom.js';

export const hooks = { go() {}, rerender() {}, toast() {}, retrain() {} };

export const simBadge = (text = 'Demo data') => h('span', { class: 'simbadge', title: 'This building is built in for demonstration: its history is replayed up to the “present” you choose.' }, text);
export const section = (title, sub, badge) => h('div', { class: 'sec' }, h('h2', null, title), badge || null, sub ? h('p', null, sub) : null);
export const card = (cls, ...kids) => h('div', { class: 'card ' + (cls || '') }, ...kids);
export const stat = (label, big, sub, cls = '') => h('div', { class: 'card ' + cls }, h('div', { class: 'label' }, label), h('div', { class: 'stat-big' }, big), h('div', { class: 'stat-sub' }, sub));
export const callout = (...kids) => h('div', { class: 'callout' }, ...kids);
export const chartBox = (cls = '') => { const canvas = h('canvas'); return { box: h('div', { class: 'chart-box ' + cls }, canvas), canvas }; };

export function seg(options, current, onPick) {
  return h('div', { class: 'seg' }, options.map(([val, label]) => h('button', { class: val === current ? 'on' : '', onclick: () => onPick(val) }, label)));
}
export function slider({ label, min, max, step = 1, value, fmt, onInput, onChange, hint }) {
  const out = h('b', null, fmt(value));
  const input = h('input', { type: 'range', min, max, step, value });
  input.addEventListener('input', () => { out.textContent = fmt(+input.value); onInput && onInput(+input.value); });
  input.addEventListener('change', () => onChange(+input.value));
  return h('div', { class: 'field' }, h('span', null, label), h('div', { class: 'range-row' }, input, out), hint ? h('small', null, hint) : null);
}
export const csvDownload = (name, rows) => {
  const csv = rows.map((r) => r.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : `"${v}"`)).join(',')).join('\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: name });
  document.body.append(a); a.click(); a.remove();
};
export const FEATURE_NAMES = {
  lag_1: "Last hour's demand", lag_2: 'Demand 2 hours ago', lag_3: 'Demand 3 hours ago', lag_24: 'Same hour yesterday', lag_48: 'Same hour 2 days ago',
  lag_168: 'Same hour last week', roll_mean_24: 'Average of last 24 h', roll_std_24: 'Swings in last 24 h', roll_mean_168: 'Average of last week',
  hour: 'Hour of day', dayofweek: 'Day of week', month: 'Month', is_friday: 'Is it Friday', hour_sin: 'Hour (cycle)', hour_cos: 'Hour (cycle, 2)',
  doy_sin: 'Season (cycle)', doy_cos: 'Season (cycle, 2)', Temp: 'Temperature', Hum: 'Humidity', 'MAX Tem': 'Daily max temp', 'Min Tem': 'Daily min temp',
  temp_range: 'Temp swing', cooling_deg: 'Cooling need', is_offday: 'Rest day / holiday',
};
export const nfc = nf;

// Line icons for the quick tiles (teal on a pale teal disc, one small bright accent).
const ICON_BG = '<circle cx="32" cy="32" r="30" fill="#DCEEEA"/>';
export const ICONS = {
  forecast: `<svg viewBox="0 0 64 64" aria-hidden="true">${ICON_BG}<path d="M14 44h36" stroke="#0B5C56" stroke-width="2.4" stroke-linecap="round" fill="none"/><path d="M15 38l10-9 8 6 15-16" stroke="#0F766E" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="48" cy="19" r="4" fill="#19A596"/><circle cx="25" cy="29" r="2.6" fill="#0B5C56"/><circle cx="33" cy="35" r="2.6" fill="#0B5C56"/></svg>`,
  whatif: `<svg viewBox="0 0 64 64" aria-hidden="true">${ICON_BG}<g stroke="#0B5C56" stroke-width="2.6" stroke-linecap="round"><path d="M16 22h32M16 32h32M16 42h32"/></g><circle cx="26" cy="22" r="4.6" fill="#fff" stroke="#0F766E" stroke-width="2.6"/><circle cx="40" cy="32" r="4.6" fill="#19A596" stroke="#0F766E" stroke-width="2.6"/><circle cx="29" cy="42" r="4.6" fill="#fff" stroke="#0F766E" stroke-width="2.6"/></svg>`,
  savings: `<svg viewBox="0 0 64 64" aria-hidden="true">${ICON_BG}<circle cx="30" cy="30" r="14" fill="#fff" stroke="#0F766E" stroke-width="2.8"/><text x="30" y="35" text-anchor="middle" font-family="Inter, sans-serif" font-size="12" font-weight="700" fill="#0B5C56">RM</text><path d="M48 36v12M43 43l5 5 5-5" stroke="#19A596" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
  bills: `<svg viewBox="0 0 64 64" aria-hidden="true">${ICON_BG}<path d="M20 15h19l7 7v27H20z" fill="#fff" stroke="#0F766E" stroke-width="2.8" stroke-linejoin="round"/><path d="M39 15v7h7" fill="none" stroke="#0F766E" stroke-width="2.8" stroke-linejoin="round"/><path d="M26 29h14M26 35h14M26 41h8" stroke="#0B5C56" stroke-width="2.4" stroke-linecap="round"/><circle cx="44" cy="44" r="8" fill="#19A596"/><text x="44" y="47.4" text-anchor="middle" font-family="Inter, sans-serif" font-size="8.5" font-weight="700" fill="#fff">RM</text></svg>`,
};
export const tiles = (items, go) => h('div', { class: 'tiles' }, items.map(([page, label, icon]) => h('button', { class: 'tile', onclick: () => go(page) }, h('span', { html: ICONS[icon] }), label)));
