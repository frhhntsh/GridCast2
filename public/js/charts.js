// Chart.js helpers + small plugins for peak bands, reference lines and highlighted windows.
const C = window.Chart;
export const COL = { ink: '#14201F', soft: '#4F5C5A', teal: '#0F766E', tealDeep: '#0B5C56', tealLight: '#5FBDB0', purple: '#5B6B73', orange: '#C58426', orangeDeep: '#A06815',
  sky: '#9CC5BE', skyDeep: '#5E9F98', peach: 'rgba(201,138,27,.13)', ok: '#0F8F83', alert: '#BF4A2F', grid: 'rgba(20,32,31,.07)', lilac: '#E8E0CF', sand: '#D9CFB8' };

C.defaults.font.family = "'Inter', system-ui, sans-serif";
C.defaults.font.size = 12.5;
C.defaults.color = COL.soft;
C.defaults.animation = false;
C.defaults.plugins.legend.labels.usePointStyle = true;
C.defaults.plugins.legend.labels.boxWidth = 8;
C.defaults.plugins.legend.labels.boxHeight = 8;

const peakBands = {
  id: 'peakBands',
  beforeDatasetsDraw(chart, _a, opts) {
    if (!opts || !opts.ranges || !opts.ranges.length) return;
    const { ctx, chartArea, scales } = chart, x = scales.x;
    const step = chart.data.labels.length > 1 ? x.getPixelForValue(1) - x.getPixelForValue(0) : 0;
    ctx.save(); ctx.fillStyle = opts.color || COL.peach;
    for (const [a, b] of opts.ranges) {
      const x0 = Math.max(chartArea.left, x.getPixelForValue(a) - step / 2), x1 = Math.min(chartArea.right, x.getPixelForValue(b) + step / 2);
      ctx.fillRect(x0, chartArea.top, x1 - x0, chartArea.bottom - chartArea.top);
    }
    if (opts.label && opts.ranges[0]) {
      ctx.fillStyle = COL.orangeDeep; ctx.font = "600 11.5px 'Inter', sans-serif";
      const [a] = opts.ranges[0]; ctx.fillText(opts.label, Math.max(chartArea.left, x.getPixelForValue(a) - step / 2) + 8, chartArea.top + 15);
    }
    ctx.restore();
  },
};
const hline = {
  id: 'hline',
  afterDatasetsDraw(chart, _a, opts) {
    if (!opts || opts.y == null || isNaN(opts.y)) return;
    const { ctx, chartArea, scales } = chart, y = scales.y.getPixelForValue(opts.y);
    if (y < chartArea.top || y > chartArea.bottom) return;
    ctx.save(); ctx.strokeStyle = opts.color || COL.alert; ctx.lineWidth = 1.6; ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.moveTo(chartArea.left, y); ctx.lineTo(chartArea.right, y); ctx.stroke();
    ctx.setLineDash([]); ctx.fillStyle = opts.color || COL.alert; ctx.font = "600 11.5px 'Inter', sans-serif"; ctx.textAlign = 'right';
    ctx.fillText(opts.label || '', chartArea.right - 8, y - 6); ctx.restore();
  },
};
const notes = {
  id: 'notes',
  afterDatasetsDraw(chart, _a, opts) {
    if (!opts || !opts.items) return;
    const { ctx, scales, chartArea } = chart;
    for (const n of opts.items) {
      const px = scales.x.getPixelForValue(n.i), py = scales.y.getPixelForValue(n.v);
      let tx = px + (n.dx || -90), ty = py + (n.dy || -46);
      tx = Math.min(Math.max(tx, chartArea.left + 4), chartArea.right - 130); ty = Math.min(Math.max(ty, chartArea.top + 16), chartArea.bottom - 6);
      ctx.save(); ctx.fillStyle = n.color || COL.orangeDeep; ctx.strokeStyle = n.color || COL.orangeDeep; ctx.lineWidth = 1.8; ctx.font = "600 12px 'Inter', sans-serif"; ctx.textAlign = 'left';
      ctx.fillText(n.text, tx, ty);
      const w = ctx.measureText(n.text).width, sx = tx + w / 2, sy = ty + (ty < py ? 6 : -18);
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo((sx + px) / 2 + 12, (sy + py) / 2 - 6, px - (px > sx ? 7 : -7), py - (py > sy ? 8 : -8)); ctx.stroke();
      ctx.restore();
    }
  },
};
const windowBand = {
  id: 'windowBand',
  beforeDatasetsDraw(chart, _a, opts) {
    if (!opts || !opts.ranges || !opts.ranges.length) return;
    const { ctx, chartArea, scales } = chart, x = scales.x;
    const step = x.getPixelForValue(1) - x.getPixelForValue(0);
    ctx.save(); ctx.fillStyle = opts.color || 'rgba(15,118,110,.14)';
    for (const [a, b] of opts.ranges) {
      const x0 = Math.max(chartArea.left, x.getPixelForValue(a) - step / 2), x1 = Math.min(chartArea.right, x.getPixelForValue(b) + step / 2);
      ctx.fillRect(x0, chartArea.top, x1 - x0, chartArea.bottom - chartArea.top);
      if (opts.label) { ctx.fillStyle = '#0B5C56'; ctx.font = "600 11.5px 'Inter', sans-serif"; ctx.fillText(opts.label, x0 + 6, chartArea.bottom - 8); ctx.fillStyle = opts.color || 'rgba(15,118,110,.14)'; }
    }
    ctx.restore();
  },
};
C.register(peakBands, windowBand, hline, notes);

const live = [];
export function destroyCharts() { while (live.length) { try { live.pop().destroy(); } catch (e) { /* already gone */ } } }
const mountQueue = [];
export const afterMount = (fn) => mountQueue.push(fn);
export function runMount() {
  while (mountQueue.length) { const fn = mountQueue.shift(); try { fn(); } catch (e) { console.error('chart mount failed', e); } }   // one broken chart must never take the others down
}
/** Redraw every chart once the page has settled (guards against a canvas that was composited before its layer was ready). */
export function redrawCharts() { for (const c of live) { try { c.resize(); c.update('none'); } catch (e) { /* ignore */ } } }

export function make(canvas, type, data, options = {}) {
  const base = {
    responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
    plugins: { legend: { position: 'top', align: 'start' }, tooltip: { backgroundColor: 'rgba(20,32,31,.92)', titleFont: { family: 'Inter', weight: '600' }, bodyFont: { family: 'Inter' }, padding: 11, cornerRadius: 12, boxPadding: 4 } },
    scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 12 } }, y: { grid: { color: COL.grid }, border: { display: false } } },
  };
  const merge = (a, b) => { for (const k of Object.keys(b)) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]); else a[k] = b[k]; } return a; };
  try {
    const chart = new C(canvas, { type, data, options: merge(base, options) });
    live.push(chart);
    return chart;
  } catch (e) {
    console.error('chart could not be drawn', e);
    const box = canvas.parentElement; if (box) { box.textContent = ''; const p = document.createElement('p'); p.className = 'tiny'; p.style.padding = '24px 4px'; p.textContent = `This chart could not be drawn (${String(e.message || e).slice(0, 120)}). Reloading the page usually fixes it.`; box.append(p); }
    return null;
  }
}
export const ranges = (mask, from, to) => {  // contiguous index ranges where mask is 1, relative to `from`
  const out = []; let start = null;
  for (let i = from; i < to; i++) {
    if (mask[i] && start === null) start = i;
    if (start !== null && (!mask[i] || i === to - 1)) { out.push([start - from, (mask[i] ? i : i - 1) - from]); start = null; }
  }
  return out;
};
