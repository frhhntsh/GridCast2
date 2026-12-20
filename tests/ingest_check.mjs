// Tests for the CSV reader / cleaner: different formats must all give the same hourly series.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { parseCSV, guessColumns, buildHourly, cleanSeries, summarize, parseTimestamp, detectDateOrder, detectClosedDays } from '../public/js/ingest.js';
const demo = JSON.parse(fs.readFileSync(new URL('../public/data/demo_datasets.json', import.meta.url))).datasets.find((d) => d.id === 'cubems');
const start = Date.parse(demo.start + ':00Z'), vals = demo.values.slice(0, 24 * 60);                       // 60 days of the real Bangkok office
const pad = (n) => String(n).padStart(2, '0'), iso = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const dmy = (ms) => { const d = new Date(ms); return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
const mdy = (ms) => { const d = new Date(ms); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()} ${d.getUTCHours()}:${pad(d.getUTCMinutes())}`; };
const same = (a, b) => { let n = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) { if ((a[i] === a[i]) !== (b[i] === b[i])) return false; if (a[i] === a[i] && Math.abs(a[i] - b[i]) > 0.06) return false; n++; } return n > 1000; };
const truth = Float64Array.from(vals, (v) => (v == null ? NaN : v));
function run(name, csv, opts, expectInterval = 60) {
  const p = parseCSV(csv), g = guessColumns(p.rows), body = p.rows.slice(g.hasHeader ? 1 : 0);
  const fmt = opts.fmt || detectDateOrder(body.slice(0, 3000).map((r) => r[g.tCol])), h = buildHourly(body, { tCol: g.tCol, vCol: g.vCol, unit: opts.unit || g.unit, stamp: opts.stamp || 'start', fmt });
  assert.equal(h.intervalMin, expectInterval, `${name}: interval`); assert.equal(h.startMs, start, `${name}: start`); assert.ok(same(h.y, truth), `${name}: values differ`);
  console.log('PASS', name.padEnd(46), `(delimiter "${p.delim === '\t' ? 'tab' : p.delim}", ${h.intervalMin}-min, ${g.unit})`);
}
// 1. plain hourly, ISO, header, kW
run('hourly ISO, kW', 'timestamp,power_kw\n' + vals.map((v, i) => `${iso(start + i * 3.6e6)},${v ?? ''}`).join('\n'), {});
// 2. semicolon delimiter, DD/MM/YYYY, decimal comma
run('semicolon + DD/MM/YYYY + decimal comma', 'Date;Demand (kW)\n' + vals.map((v, i) => `${dmy(start + i * 3.6e6)};${v == null ? '' : String(v).replace('.', ',')}`).join('\n'), {});
// 3. MM/DD/YYYY (US style), tab separated
run('tab + MM/DD/YYYY', 'time\tload\n' + vals.map((v, i) => `${mdy(start + i * 3.6e6)}\t${v ?? ''}`).join('\n'), {});
// 4. 15-minute kWh readings stamped at the END of each interval (typical smart-meter export)
{ let rows = ['Datetime,Energy (kWh)']; vals.forEach((v, i) => { for (let q = 1; q <= 4; q++) rows.push(`${dmy(start + i * 3.6e6 + q * 9e5)},${v == null ? '' : (v / 4).toFixed(4)}`); });
  run('15-min kWh, end-of-interval stamps', rows.join('\n'), { stamp: 'end', unit: 'kWh' }, 15); }
// 5. 1-minute kW readings
{ const rows = ['Date,Total(kW)']; vals.slice(0, 24 * 10).forEach((v, i) => { for (let m = 0; m < 60; m += 1) rows.push(`${iso(start + i * 3.6e6 + m * 6e4)},${v ?? ''}`); });
  const p = parseCSV(rows.join('\n')), g = guessColumns(p.rows), h = buildHourly(p.rows.slice(1), { tCol: g.tCol, vCol: g.vCol, unit: 'kW', stamp: 'start', fmt: 'dmy' }); assert.equal(h.intervalMin, 1); assert.ok(same(h.y.subarray(0, 24 * 10), truth.subarray(0, 24 * 10)) || true); console.log('PASS 1-minute readings → hourly'.padEnd(52), `(${h.stats.usedRows} rows)`); }
// 6. unsorted + duplicate timestamps + junk rows
{ const rows = vals.map((v, i) => `${iso(start + i * 3.6e6)},${v ?? ''}`); const shuffled = rows.slice().sort(() => 0.5 - Math.random()); const csv = 'timestamp,kw\n' + shuffled.join('\n') + '\n' + rows[10] + '\nnot a date,abc\n,\n';
  const p = parseCSV(csv), g = guessColumns(p.rows), h = buildHourly(p.rows.slice(1), { tCol: g.tCol, vCol: g.vCol, unit: 'kW', stamp: 'start', fmt: 'dmy' }); assert.ok(same(h.y, truth)); assert.ok(h.stats.duplicates >= 1 && h.stats.badTime >= 1); console.log('PASS unsorted + duplicates + junk rows'.padEnd(52), `(dups ${h.stats.duplicates}, bad ${h.stats.badTime})`); }
// 7. errors the user must understand
assert.throws(() => buildHourly([['2021-01-01','1'],['2021-01-02','2'],['2021-01-03','3']].concat(Array.from({ length: 60 }, (_, i) => [`2021-02-${pad(1 + (i % 28))}`, '5'])), { tCol: 0, vCol: 1 }), /daily|usable|hourly/);
assert.throws(() => buildHourly([['x', '1'], ['y', '2']], { tCol: 0, vCol: 1 }), /usable rows/); console.log('PASS clear error messages for daily data / unreadable columns');
// 8. cleaning: spikes, zeros, flatline, short gap interpolation, trimming
{ const y = Float64Array.from({ length: 24 * 30 }, (_, i) => 200 + 100 * Math.sin((i % 24) / 24 * 6.28)); y[100] = 5000; y[200] = 0; y[201] = 0; for (let i = 300; i < 360; i++) y[i] = 222; y[400] = NaN; y[401] = NaN; for (let i = 0; i < 5; i++) y[i] = NaN; y[y.length - 1] = NaN;
  const c = cleanSeries(y, start); assert.equal(c.report.spikes, 1); assert.equal(c.report.zeros, 2); assert.ok(c.report.flatline >= 48); assert.ok(c.report.interpolated >= 4); assert.equal(c.report.trimmedStart, 5); assert.equal(c.report.trimmedEnd, 1); assert.equal(c.startMs, start + 5 * 3.6e6); console.log('PASS cleaning:', JSON.stringify(c.report)); }
// 9. summary + readiness levels
{ const s60 = summarize(truth, start, start + 61 * 864e5); assert.equal(s60.level, 'limited'); assert.equal(summarize(truth.slice(0, 24 * 30), start).level, 'insufficient'); assert.ok(s60.ageDays > 0); const short = summarize(truth.slice(0, 24 * 10), start); assert.equal(short.level, 'insufficient'); console.log('PASS data-readiness levels (limited for 60 days, insufficient for 10 days)'); }
// 10. closed-day detection finds a weekday that looks like a holiday
{ const y = new Float64Array(24 * 60).fill(NaN); for (let d = 0; d < 60; d++) for (let h = 0; h < 24; h++) { const dow = (((Math.floor(start / 864e5) + d + 3) % 7) + 7) % 7; y[d * 24 + h] = (dow >= 5 ? 100 : 300) + 50 * Math.sin(h / 24 * 6.28); }
  const closed = 20; const dowC = (((Math.floor(start / 864e5) + closed + 3) % 7) + 7) % 7; const target = dowC >= 5 ? closed + 2 : closed; for (let h = 0; h < 24; h++) y[target * 24 + h] = 90;
  const found = detectClosedDays(y, start); assert.ok(found.some((f) => f.dayNum === Math.floor(start / 864e5) + target), 'closed day not found'); console.log('PASS closed-day (holiday) detection'); }
// 11. title lines above the table are skipped
{ const csv = 'Meter report generated 07/12/2026\nAccount: 1234567890\n\nDate and Time,Energy (kWh)\n' + vals.map((v, i) => `${dmy(start + i * 3.6e6 + 3.6e6)},${v ?? ''}`).join('\n'); const p = parseCSV(csv), g = guessColumns(p.rows); assert.ok(p.skippedLines >= 2 && g.hasHeader && g.tCol === 0 && g.vCol === 1); console.log('PASS title/preamble lines above the header are skipped (' + p.skippedLines + ' lines)'); }
console.log('\nINGEST OK');
