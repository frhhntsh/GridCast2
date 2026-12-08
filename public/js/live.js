// GridCast – the "live" layer: from a trained model and the meter history to everything the dashboard needs about the PRESENT and the FUTURE:
// the 7-day forecast with ranges, this month so far + projection, upcoming peak risk, and the planning windows used by What-if / Savings.
import { makeTimeline, peakMask, mdMaskFor, monthlyBills, exceedProb } from './engine.js';
import { forecastPath, rangeFor, typicalProfile, profValue, bucketOf, hourOf, dowOf, msOf, H_STEPS } from './forecast.js';

const H = 3.6e6;

function monthWindow(startMs, O, anchorMs) {
  const d = new Date(anchorMs), ms0 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), nxt = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return { ms0, days: Math.round((nxt - ms0) / 864e5), offset: Math.round((ms0 - startMs) / H), label: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}` };
}

/** y: cleaned hourly kW (NaN = missing). O: index of the last hour treated as observed. tariff may carry offDates (holidays). */
export function buildLive({ y, startMs, O, model, tariff, marginPct = 3 }) {
  const fc = forecastPath(model, y, startMs, O, H_STEPS), lo = new Float64Array(H_STEPS), hi = new Float64Array(H_STEPS);
  for (let k = 1; k <= H_STEPS; k++) { const [l, h] = rangeFor(model, k, fc[k - 1]); lo[k - 1] = Math.max(0, l); hi[k - 1] = h; }
  const prof = typicalProfile(y, O, startMs, 4, model.offDays), nextMs = msOf(startMs, O + 1);
  const profAt = (ms) => profValue(prof, startMs, Math.round((ms - startMs) / H), model.offDays);

  // ---- the billing month that contains the next hour: actual so far + forecast + typical week for the rest
  const w = monthWindow(startMs, O, nextMs), tl = makeTimeline(w.ms0, w.days), N = tl.N, kw = new Float64Array(N), src = new Uint8Array(N);   // src: 0 = measured, 1 = forecast, 2 = typical-week projection, 3 = filled-in gap
  let filled = 0;
  for (let j = 0; j < N; j++) {
    const i = w.offset + j;
    if (i <= O) { if (i >= 0 && y[i] === y[i]) kw[j] = y[i]; else { kw[j] = profAt(w.ms0 + j * H); src[j] = 3; filled++; } }
    else if (i - O <= H_STEPS) { kw[j] = fc[i - O - 1]; src[j] = 1; }
    else { kw[j] = profAt(w.ms0 + j * H); src[j] = 2; }
  }
  const pm = peakMask(tl, tariff), md = mdMaskFor(tl, tariff, pm), from = Math.max(0, O + 1 - w.offset);          // first future hour inside the window
  let mdSoFar = NaN, mdSoFarAt = -1; for (let j = 0; j < Math.min(N, from); j++) if (md[j] && src[j] === 0 && (isNaN(mdSoFar) || kw[j] > mdSoFar)) { mdSoFar = kw[j]; mdSoFarAt = j; }
  const upl = 1 + (tariff.mdUplift || 0) / 100;
  const kwToDate = Float64Array.from(kw, (v, j) => (j < from ? v : 0));
  const bills = { projected: monthlyBills(kw, tl, pm, md, tariff)[0], toDate: monthlyBills(kwToDate, tl, pm, md, tariff)[0] };
  const cur = { tl, kw, src, pm, md, from, mdSoFar, mdSoFarAt, bills, label: w.label, filled, offset: w.offset };

  // ---- a typical full month (the next calendar month) built from the typical week: the planning baseline for "what if we did this every day"
  const d = new Date(w.ms0 + w.days * 864e5), nw = monthWindow(startMs, O, Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 15)), tlN = makeTimeline(nw.ms0, nw.days), kwN = new Float64Array(tlN.N);
  for (let j = 0; j < tlN.N; j++) kwN[j] = profAt(nw.ms0 + j * H);
  const pmN = peakMask(tlN, tariff), mdN = mdMaskFor(tlN, tariff, pmN);
  const next = { tl: tlN, kw: kwN, pm: pmN, md: mdN, from: 0, label: nw.label, bills: monthlyBills(kwN, tlN, pmN, mdN, tariff)[0] };

  // ---- upcoming hours: chance of beating this month's highest demand so far (only hours inside the current month window are judged)
  const risk = [];
  for (let k = 1; k <= H_STEPS; k++) {
    const j = O + k - w.offset; if (j < 0 || j >= N) { risk.push({ k, level: 'new', p: NaN, inMd: false }); continue; }
    const inMd = !!md[j], pred = fc[k - 1], b = bucketOf(k); let p = NaN, level = 'ok';
    if (!inMd) level = 'quiet';
    else if (isNaN(mdSoFar)) level = 'new';
    else {
      p = exceedProb(model.relQ[b], mdSoFar / upl / Math.max(pred, 1e-6) - 1);
      level = pred * upl > mdSoFar ? 'alert' : p >= 0.5 ? 'alert' : (p >= 0.2 || pred * upl >= mdSoFar * (1 - marginPct / 100)) ? 'watch' : 'ok';
    }
    risk.push({ k, level, p, inMd, t: O + k, pred, lo: lo[k - 1], hi: hi[k - 1] });
  }
  return { O, startMs, fc, lo, hi, prof, cur, next, risk, nowMs: msOf(startMs, O), nextMs, tariff, upl };
}

/** Status of the next hour (k = 1) for the headline card. */
export function nextHourStatus(live) {
  const r = live.risk[0], k1 = live.fc[0]; let tone = 'ok', label = 'All good';
  if (r.level === 'quiet') { tone = 'ok'; label = 'Quiet hour'; } else if (r.level === 'new') { tone = 'info'; label = 'New month'; } else if (r.level === 'alert') { tone = 'alert'; label = 'Peak alert'; } else if (r.level === 'watch') { tone = 'watch'; label = 'Getting high'; }
  return { tone, label, nxt: k1, lo: live.lo[0], hi: live.hi[0], p: r.p, run: live.cur.mdSoFar, inMd: r.inMd, extra: r.level === 'alert' && !isNaN(live.cur.mdSoFar) ? Math.max(0, k1 * live.upl - live.cur.mdSoFar) * (live.tariff.capacity + live.tariff.network) * (1 + (live.tariff.otherPct || 0) / 100) : 0 };
}

/** Per-day outlook of the 7-day forecast. */
export function dailyOutlook(live) {
  const out = []; const O = live.O, sM = live.startMs;
  for (let k = 1; k <= H_STEPS;) {
    const t0 = O + k, day = Math.floor((sM + t0 * H) / 864e5); let e = 0, pk = -1, pkAt = 0, pmax = 0, c = 0, lo = 0, hi = 0, judged = false;
    let kk = k; while (kk <= H_STEPS && Math.floor((sM + (O + kk) * H) / 864e5) === day) { const v = live.fc[kk - 1]; e += v; c++; lo += live.lo[kk - 1]; hi += live.hi[kk - 1]; if (v > pk) { pk = v; pkAt = hourOf(sM, O + kk); } const r = live.risk[kk - 1]; if (!isNaN(r.p)) { judged = true; if (r.p > pmax) pmax = r.p; } kk++; }
    out.push({ dayNum: day, hours: c, kwh: e, peak: pk, peakHour: pkAt, riskMax: pmax, judged, partial: c < 24 }); k = kk;
  }
  return out;
}

/** Is the hour with index t inside the tariff's peak period? (same rule as engine.peakMask, for single hours) */
export function peakAt(tariff, startMs, t) {
  const hr = hourOf(startMs, t), dw = dowOf(startMs, t), dn = Math.floor((startMs + t * H) / 864e5);
  return hr >= tariff.peakStart && hr < tariff.peakEnd && !tariff.offDays.includes(dw) && !(tariff.offDates && tariff.offDates.includes(dn));
}
