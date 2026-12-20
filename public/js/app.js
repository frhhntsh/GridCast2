// GridCast.my – app shell: navigation, demo "present" controls, training strip, session restore.
import { h, fmtDate, fmtHour, isoDate, LOGO_SVG } from './dom.js';
import { S, MODES, restore, save, useDemo, startTraining, recompute, advance, demoWindow, setPresent, clearSaved } from './store.js';
import { destroyCharts, runMount, redrawCharts } from './charts.js';
import { hooks, simBadge } from './ui.js';
import { pageSetup } from './pages_setup.js';
import { pageNow, pageForecast } from './pages_forecast.js';
import { pageUsage, pageBills } from './pages_hist.js';
import { pageWhatIf, pageSavings } from './pages_plan.js';

const PAGES = { setup: ['Setup', pageSetup], now: ['Now', pageNow], forecast: ['Forecast', pageForecast], usage: ['Usage', pageUsage], bills: ['Bills', pageBills], whatif: ['What-if', pageWhatIf], savings: ['Savings', pageSavings] };
const NEEDS_MODEL = new Set(['now', 'forecast', 'usage', 'bills', 'whatif', 'savings']);
const $ = (s) => document.querySelector(s);
const H = 3.6e6;
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let enter = true, wasGate = false;           // animate when a page is opened (or the first results appear), never while sliders are being dragged

/** Staggered fade-up for the page's main blocks, and a short count-up for the big headline numbers. */
function playEntrance(root) {
  if (REDUCED) return;
  const sel = '.hero, .card, .saving, .sec, .pick, .lever, .strip, .callout, h1', all = [...root.querySelectorAll(sel)];
  const top = all.filter((el) => !all.some((o) => o !== el && o.contains(el)) && !el.querySelector('canvas'));      // panels that hold a chart appear instantly: canvases and moving layers do not mix well on every graphics card
  top.forEach((el, i) => { el.classList.add('reveal'); el.style.animationDelay = Math.min(i, 9) * 55 + 'ms'; });
  root.querySelectorAll('.hero-num, .stat-big').forEach((el) => {
    const t = el.firstChild; if (!t || t.nodeType !== 3 || el.childNodes.length > 2) return;
    const m = t.nodeValue.match(/^(\D*?)(\d[\d,]*(?:\.\d+)?)(\D*)$/); if (!m) return;
    const final = t.nodeValue, target = parseFloat(m[2].replace(/,/g, '')), dec = (m[2].split('.')[1] || '').length; if (!isFinite(target) || target === 0) return;
    const t0 = performance.now(), dur = 850;
    const step = (now) => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); t.nodeValue = k >= 1 ? final : m[1] + (target * e).toLocaleString('en-MY', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[3]; if (k < 1) requestAnimationFrame(step); };
    t.nodeValue = m[1] + (0).toLocaleString('en-MY', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[3]; requestAnimationFrame(step);
  });
}

hooks.toast = (msg) => { document.querySelectorAll('.toast').forEach((n) => n.remove()); const t = h('div', { class: 'toast' }, msg); document.body.append(t); setTimeout(() => t.remove(), 4200); };

let noticeOff = false;
const PAGE_INFO = {
  setup: ['Setup', 'Tell GridCast about your building and let it learn from your meter readings.'],
  now: ['Now', 'Where your building stands this hour, and what to do about it.'],
  forecast: ['Forecast', 'What to expect over the next seven days.'],
  usage: ['Usage', 'How your building has used electricity so far.'],
  bills: ['Bills', 'What your TNB bill is made of, and where the peak charge comes from.'],
  whatif: ['What-if', 'Try a change and see what it could do to your bill.'],
  savings: ['Savings', 'The best way to cut your monthly peak charge.'] };
const WAVE = '<svg viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 34C180 6 360 6 560 26S940 62 1160 40 1380 8 1440 18V60H0Z"/></svg>';

function noticeBar() {
  if (noticeOff) return null;
  const msg = S.mode === MODES.demo ? ['You are looking at a demo building. ', 'Its readings are synthetic and the savings shown are simulated, not measured.'] : ['Savings shown here are simulated from your data, not measured. ', 'Forecasts are estimates with a stated range.'];
  return h('div', { class: 'notice' }, h('div', { class: 'notice-in' }, h('span', null, h('b', null, msg[0]), msg[1]),
    h('button', { class: 'notice-x', 'aria-label': 'Hide this message', title: 'Hide this message', onclick: () => { noticeOff = true; render(); } }, '×')));
}

function header() {
  const s = S.settings, nav = h('nav', { class: 'nav', 'aria-label': 'Main' }, Object.entries(PAGES).map(([k, [label]]) => h('button', { class: S.page === k ? 'on' : '', onclick: () => hooks.go(k) }, label)));
  const mode = S.mode === MODES.demo ? 'Demo building' : S.mode === MODES.upload ? 'Your data' : 'Not set up';
  return h('header', { class: 'top' },
    h('div', { class: 'util' }, h('div', { class: 'wrap util-in' }, h('span', { class: 'util-note' }, 'Know your peak before it costs you'),
      h('div', { class: 'util-right' }, S.mode === MODES.demo ? [simBadge(), h('span', { class: 'util-sep' })] : null,
        h('button', { class: 'who', title: 'Change building or data', onclick: () => hooks.go('setup') }, s.building, h('small', null, mode))))),
    h('div', { class: 'wrap mainbar' },
      h('a', { class: 'logo', href: '#', onclick: (e) => { e.preventDefault(); hooks.go(S.data ? 'now' : 'setup'); } }, h('span', { html: LOGO_SVG }), h('span', { class: 'logo-word' }, 'GridCast', h('i', null, '.my'))),
      nav));
}

function banner() {
  const [t, d] = PAGE_INFO[S.page] || ['', ''];
  return h('section', { class: 'banner' }, h('div', { class: 'banner-in' }, h('div', { class: 'banner-title' }, t), h('p', { class: 'banner-sub' }, d)), h('span', { html: WAVE }));
}

function demoBar() {
  if (S.mode !== MODES.demo || !S.data) return null;
  const nowMs = S.data.startMs + S.O * H, w = demoWindow(), d = new Date(nowMs);
  const date = h('input', { type: 'date', value: isoDate(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), min: new Date(w.min).toISOString().slice(0, 10), max: new Date(w.max).toISOString().slice(0, 10) });
  const hr = h('select', null, Array.from({ length: 24 }, (_, k) => h('option', { value: k, selected: k === d.getUTCHours() }, fmtHour(k))));
  const apply = () => { if (!date.value) return; setPresent(`${date.value}T${String(hr.value).padStart(2, '0')}:00`); S.model = null; S.live = null; save(); startTraining(hooks.rerender); };
  return h('div', { class: 'wrap' }, h('div', { class: 'clock' },
    h('div', { class: 'clock-tag' }, 'Demo present'),
    h('div', { class: 'clock-read' }, `${fmtDate(nowMs, true)} · ${fmtHour(d.getUTCHours())}`),
    h('label', null, 'Date', date), h('label', null, 'Hour', hr),
    h('button', { class: 'chipbtn accent', onclick: apply, title: 'Forget everything after this moment and learn again' }, 'Set present & re-train'),
    h('div', { class: 'jumps' }, h('button', { class: 'chipbtn', onclick: () => { advance(1); hooks.rerender(); } }, '+1 hour'), h('button', { class: 'chipbtn', onclick: () => { advance(24); hooks.rerender(); } }, '+1 day'),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: S.showTruth !== false, onchange: (e) => { S.showTruth = e.target.checked; hooks.rerender(); } }), 'show what really happened')),
    h('div', { class: 'clock-note' }, 'Demo only: the model has seen nothing after the present. “+1 hour / +1 day” lets time pass (the live system re-forecasts from the new readings). Your own building runs “live” from your latest reading.')));
}

function trainStrip() {
  const m = S.modelState; if (m.state !== 'training') return null;
  return h('div', { class: 'wrap' }, h('div', { class: 'strip' }, h('b', null, 'GridCast is learning your building…'), h('div', { class: 'progress', style: 'flex:1;min-width:160px' }, h('span', { style: `width:${Math.round(m.p * 100)}%` })), h('span', { class: 'tiny' }, `${Math.round(m.p * 100)}% · ${m.label}`)));
}

function footer() {
  const link = (k, label) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); hooks.go(k); } }, label);
  const mode = S.mode === MODES.demo ? 'Demo building (synthetic readings)' : S.mode === MODES.upload ? 'Your own meter data' : 'No building chosen yet';
  const band = h('div', { class: 'foot-main' }, h('div', { class: 'wrap foot-grid' },
    h('div', { class: 'foot-col' }, h('div', { class: 'foot-brand' }, h('span', { class: 'foot-logo', html: LOGO_SVG.replace('id="lg"', 'id="lg2"').replace('url(#lg)', 'url(#lg2)') }), h('span', { class: 'foot-word' }, 'GridCast', h('i', null, '.my'))),
      h('p', { style: 'margin-top:14px;max-width:34ch' }, 'Know your peak before it costs you.')),
    h('div', { class: 'foot-col' }, h('h4', null, 'Quicklinks'), link('now', 'Now'), link('forecast', 'Forecast'), link('usage', 'Usage')),
    h('div', { class: 'foot-col' }, h('h4', null, 'Plan'), link('bills', 'Bills'), link('whatif', 'What-if'), link('savings', 'Savings')),
    h('div', { class: 'foot-col' }, h('h4', null, 'Your building'), h('p', null, S.settings.building || 'Not set up'), h('p', { style: 'opacity:.85' }, mode), link('setup', 'Change building or data'))));
  return [band, h('footer', null, h('div', { class: 'wrap' }, h('b', null, 'GridCast.my'), ' — AI load forecasting & demand-response decision support for Malaysian commercial buildings. Forecasts are estimates with a stated range. Tariff: TNB RP4 (from 1 Jul 2025). GridCast gives advice only and never switches equipment.'))];
}

function gate() {   // pages that need a trained model
  const m = S.modelState;
  const msg = !S.data ? ['Choose a building first', 'Upload your meter data or open a demo building on the Setup page.', 'Go to Setup'] : m.state === 'training' ? ['Learning your building…', 'This takes a few seconds.', null] : m.state === 'error' ? ['The model could not be trained', m.error, 'Back to Setup'] : ['Train the model first', 'GridCast needs to learn your building before it can forecast.', 'Train the model'];
  return h('div', { class: 'card', style: 'max-width:620px;margin:40px auto;text-align:center' }, h('div', { class: 'hand' }, 'one moment'), h('h2', { style: 'margin:6px 0' }, msg[0]), h('p', { class: 'muted' }, msg[1]),
    msg[2] ? h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn', onclick: () => (S.data && m.state === 'none' ? startTraining(hooks.rerender) : hooks.go('setup')) }, msg[2])) : null);
}

function render(progressOnly) {
  if (progressOnly) { const m = S.modelState; document.querySelectorAll('.progress > span').forEach((b) => { b.style.width = Math.round(m.p * 100) + '%'; }); document.querySelectorAll('.strip .tiny').forEach((t) => { t.textContent = `${Math.round(m.p * 100)}% · ${m.label}`; }); return; }
  destroyCharts();
  document.body.classList.toggle('training', S.modelState.state === 'training');      // the trainer needs the CPU: no continuous animation meanwhile
  if (S.model && S.data) recompute();
  const gated = NEEDS_MODEL.has(S.page) && !S.live; if (wasGate && !gated) enter = true; wasGate = gated;
  const [, fn] = PAGES[S.page]; let body;
  try { body = NEEDS_MODEL.has(S.page) && !S.live ? gate() : fn(); } catch (e) { console.error(e); body = h('div', { class: 'card errcard' }, h('h2', null, 'Something went wrong on this page'), h('p', { class: 'muted' }, String(e.message || e)), h('button', { class: 'btn small', onclick: () => hooks.go('setup') }, 'Back to Setup')); }
  $('#app').replaceChildren(noticeBar() || document.createComment(''), header(), banner(), demoBar() || document.createComment(''), trainStrip() || document.createComment(''), h('main', null, h('div', { class: 'wrap' }, body)), ...footer());
  runMount();
  if (enter) playEntrance($('main'));
  enter = false;
  setTimeout(redrawCharts, 900);
}
hooks.rerender = render;
hooks.go = (p) => { S.page = p; enter = true; window.scrollTo({ top: 0, behavior: 'instant' }); render(); window.scrollTo({ top: 0, behavior: 'instant' }); };

async function boot() {
  // http://localhost:8000/?fresh  → forget any saved building and start on the Setup page (used by the launchers, so a presentation always starts clean).
  // The marker is removed from the address straight away, so a later page reload keeps the building you set up.
  if (new URLSearchParams(location.search).has('fresh')) { clearSaved(); history.replaceState(null, '', location.pathname); }
  const r = restore(); S.validation = null;
  fetch('data/validation.json?v=2').then((x) => (x.ok ? x.json() : null)).then((v) => { if (v && v.schema_version === 1) { S.validation = v; } }).catch(() => {});
  try { await (document.fonts ? document.fonts.ready : Promise.resolve()); await document.fonts.load('600 20px Inter'); } catch (e) { /* ignore */ }
  if (r === 'demo') { try { const pend = S._pendingO; await useDemo(S.demoId); if (pend) S.O = Math.max(24 * 60, Math.min(pend, S.data.truth.length - 24 * 8)); } catch (e) { S.mode = null; S.data = null; } }
  S.page = S.data && S.settings.setupDone ? 'now' : 'setup'; render();
  if (S.data && S.settings.setupDone) startTraining(hooks.rerender);
}
const totop = h('button', { class: 'totop', 'aria-label': 'Back to top', title: 'Back to top', onclick: () => window.scrollTo({ top: 0, behavior: 'smooth' }) }, h('span', { html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V5M5 12l7-7 7 7"/></svg>' }));
document.body.append(totop);
window.addEventListener('scroll', () => totop.classList.toggle('show', window.scrollY > 420), { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) redrawCharts(); });
window.addEventListener('focus', () => redrawCharts());
boot();
