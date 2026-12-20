"""GridCast demo pack generator.

Builds a SYNTHETIC but realistic Malaysian office tower ("Menara Contoh") for presenting the upload flow, plus a set of invalid files that
trigger every error message in the app.   The data is simulated (weather, occupancy, aircond, lighting, plug loads, Malaysian public holidays,
a few realistic meter faults) — it is NOT a real building. Say so when you present.

    python demo_pack/make_demo_pack.py                    # data ends the day before today (so the app sees a fresh export)
    python demo_pack/make_demo_pack.py --end 2026-12-07   # or choose the last day of data (use the day before your presentation)

Output: demo_pack/files/*.csv|xlsx and demo_pack/files/building_settings.md
"""
import argparse, datetime as dt, os, random
import numpy as np, pandas as pd

ap = argparse.ArgumentParser()
ap.add_argument("--end", default=None, help="last day of data, YYYY-MM-DD (default: yesterday)")
ap.add_argument("--seed", type=int, default=2026)
a = ap.parse_args()
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "files"); os.makedirs(OUT, exist_ok=True)
end_day = pd.Timestamp(a.end) if a.end else pd.Timestamp(dt.date.today() - dt.timedelta(days=1))
N_DAYS = 365
idx = pd.date_range(end_day.normalize() - pd.Timedelta(days=N_DAYS - 1), periods=N_DAYS * 24, freq="h")     # hour-START timestamps
rng = np.random.default_rng(a.seed)

# ---------------------------------------------------------------- Malaysian federal / KL public holidays (weekdays only matter for an office)
# Checked against the official 2026 calendar and several published lists. Hari Raya and replacement days depend on moon sighting / government
# declaration — confirm against the official calendar before quoting them.
HOLIDAYS = {
    "2025-12-25": "Christmas Day", "2026-01-01": "New Year's Day", "2026-02-02": "Federal Territory Day / Thaipusam (replacement)",
    "2026-02-17": "Chinese New Year", "2026-02-18": "Chinese New Year (day 2)", "2026-03-23": "Hari Raya Aidilfitri (replacement)",
    "2026-05-01": "Labour Day", "2026-05-27": "Hari Raya Aidiladha", "2026-06-01": "Agong's Birthday", "2026-06-17": "Awal Muharram",
    "2026-08-25": "Maulidur Rasul", "2026-08-31": "National Day", "2026-09-16": "Malaysia Day", "2026-11-09": "Deepavali (replacement)",
}
hol_days = {pd.Timestamp(k) for k in HOLIDAYS}

# ---------------------------------------------------------------- simulation
day = idx.normalize(); hour = idx.hour.values; dow = idx.dayofweek.values; doy = idx.dayofyear.values
is_hol = np.array([d in hol_days for d in day]); wk = dow < 5
day_type = np.where(is_hol | (dow == 6), "sun", np.where(dow == 5, "sat", "wkd"))

# weather: warm all year; hottest Mar–May, wetter and a little cooler Nov–Jan; afternoon showers
days = pd.date_range(idx[0].normalize(), periods=N_DAYS, freq="D"); nd = len(days)
tm = 27.7 + 0.9 * np.cos(2 * np.pi * (days.dayofyear.values - 110) / 365) + np.cumsum(rng.normal(0, 0.25, nd)) * 0.0
anom = np.zeros(nd); [anom.__setitem__(i, 0.7 * anom[i - 1] + rng.normal(0, 0.55)) for i in range(1, nd)]
wet = np.isin(days.month.values, [11, 12, 1]) * 0.2 + 0.28; rain = rng.random(nd) < wet
tday = tm + anom
T = np.empty(len(idx))
for i, d in enumerate(days):
    h = np.arange(24); t = tday[i] + 2.9 * np.sin(2 * np.pi * (h - 9) / 24)
    if rain[i]: t[14:19] -= rng.uniform(2.0, 4.2)
    T[i * 24:(i + 1) * 24] = t

occ_wkd = np.array([.02, .02, .02, .02, .02, .03, .07, .30, .75, .92, .97, .97, .70, .72, .95, .97, .95, .80, .40, .22, .12, .07, .04, .03])
occ_fri = occ_wkd.copy(); occ_fri[12:15] = [.55, .45, .72]
occ = np.where(day_type == "wkd", np.where(dow == 4, occ_fri[hour], occ_wkd[hour]), np.where(day_type == "sat", 0.20 * occ_wkd[hour] + 0.02, 0.09 * occ_wkd[hour] + 0.015))
sched_wkd = np.array([.12] * 6 + [.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, .55, .30, .18, .14, .12, .12, .12])
sched = np.where(day_type == "wkd", sched_wkd[hour], np.where(day_type == "sat", np.where((hour >= 9) & (hour <= 15), 0.30, 0.15), 0.14))
cool = np.maximum(T - 21.5, 0) * (0.45 + 0.55 * occ)
hvac = 54.8 * cool * sched
lighting = 135 * (0.18 + 0.82 * occ)
plug = 150 * (0.28 + 0.72 * occ)
base = 200 + 25 * occ                                   # always-on: lifts, servers, security, lobby, car-park ventilation
parts = {"Aircond": hvac, "Lighting": lighting, "Plug & equipment": plug, "Always-on base": base}
total = sum(parts.values())

# realism: day-to-day variation, short-term persistence, a slow trend, evening events, two chiller-fault days
dayfac = np.exp(rng.normal(0, 0.028, nd)); f = np.repeat(dayfac, 24)
ar = np.zeros(len(idx)); e = rng.normal(0, 0.024, len(idx)); [ar.__setitem__(i, 0.85 * ar[i - 1] + e[i]) for i in range(1, len(idx))]
trend = 1 + 0.03 * np.arange(len(idx)) / len(idx)
load = total * f * np.exp(ar) * trend * np.exp(rng.normal(0, 0.012, len(idx)))
wkd_days = [i for i, d in enumerate(days) if d.dayofweek < 5 and d not in hol_days]
for i in rng.choice(wkd_days, 9, replace=False): load[i * 24 + 18:i * 24 + 22] += rng.uniform(80, 150)         # evening events
for i in rng.choice(wkd_days, 2, replace=False): load[i * 24:(i + 1) * 24] *= 1.08                          # chiller running badly
load = np.round(load, 1); hourly = pd.Series(load, index=idx)

# ---------------------------------------------------------------- the valid files: realistic meter faults are injected
def faults(s):
    s = s.copy(); log = []
    def nxt(days_from_start, weekday, hr):                       # first given weekday on/after (start + N days), at hour `hr`
        d = s.index[0].normalize() + pd.Timedelta(days=days_from_start)
        while d.dayofweek != weekday: d += pd.Timedelta(days=1)
        return d + pd.Timedelta(hours=hr)
    g0 = nxt(100, 5, 2); s[g0:g0 + pd.Timedelta(hours=4)] = np.nan; log.append(f"5-hour communication gap on {g0:%d %b %Y} (no rows)")
    z0 = nxt(230, 2, 13); s[z0:z0 + pd.Timedelta(hours=2)] = 0.0; log.append(f"3 zero readings (meter dropout) on {z0:%d %b %Y}")
    sp = nxt(280, 3, 11); s[sp] = round(s[sp] * 6, 1); log.append(f"1 spike (x6) at {sp:%d %b %Y %H:%M}")
    return s, log
valid, fault_log = faults(hourly)

def write_hourly(s, path, header=("Date Time", "Load (kW)")):
    with open(path, "w") as fh:
        fh.write(",".join(header) + "\n")
        for t, v in s.items():
            if v == v: fh.write(f"{t:%Y-%m-%d %H:%M},{v}\n")

def write_30min_kwh(s, path, seed=1):
    r = random.Random(seed)
    with open(path, "w") as fh:
        fh.write("Date and Time,Active Energy (kWh)\n")
        for t, v in s.items():
            if v != v: continue
            d = r.gauss(0, 0.03); k1, k2 = v * (1 + d), v * (1 - d)
            fh.write(f"{t + pd.Timedelta(minutes=30):%d/%m/%Y %H:%M},{k1 * 0.5:.3f}\n{t + pd.Timedelta(hours=1):%d/%m/%Y %H:%M},{k2 * 0.5:.3f}\n")

write_hourly(valid, os.path.join(OUT, "VALID_1_menara_contoh_hourly_kw.csv"))
write_30min_kwh(valid, os.path.join(OUT, "VALID_2_menara_contoh_30min_kwh_end_stamped.csv"))

# ---------------------------------------------------------------- usable but messy (shows cleaning): title lines, semicolons, decimal commas, unsorted, duplicates, N/A, footer
m = valid[valid.index >= valid.index[-1] - pd.Timedelta(days=150)]
lines = [f"{t:%d/%m/%Y %H:%M};{('N/A' if (i % 997 == 5) else str(v).replace('.', ','))}" for i, (t, v) in enumerate(m.items()) if v == v]
rnd = random.Random(5); head, body = lines[:600], lines[600:]; blocks = [body[i:i + 24] for i in range(0, len(body), 24)]; rnd.shuffle(blocks); body = [x for b in blocks for x in b]
body += rnd.sample(lines, 25)                                                       # duplicated readings
open(os.path.join(OUT, "MESSY_but_usable_export_semicolon_unsorted.csv"), "w").write("Meter report - Menara Contoh\nAccount no: 1234567890   Exported " + f"{end_day + pd.Timedelta(days=1):%d/%m/%Y}" + "\n\nDate Time;Demand (kW)\n" + "\n".join(head + body) + "\nTotal;--\n")

# ---------------------------------------------------------------- stale (valid, but old) — shows the freshness warning
shift = pd.Timedelta(days=728)                                                      # 104 weeks: weekdays stay aligned
write_hourly(pd.Series(valid.values, index=valid.index - shift), os.path.join(OUT, "WARNING_stale_export_ends_two_years_ago.csv"))

# ---------------------------------------------------------------- invalid files (each triggers a different message)
write_hourly(valid.iloc[:30], os.path.join(OUT, "INVALID_1_too_few_rows.csv"))
write_hourly(valid.iloc[:24 * 21], os.path.join(OUT, "INVALID_2_not_enough_history_3_weeks.csv"))
dsum = valid.resample("D").sum(min_count=20)
with open(os.path.join(OUT, "INVALID_3_daily_readings_only.csv"), "w") as fh:
    fh.write("Date,Daily energy (kWh)\n"); [fh.write(f"{t:%Y-%m-%d},{v:.0f}\n") for t, v in dsum.items() if v == v]
with open(os.path.join(OUT, "INVALID_4_no_date_column.csv"), "w") as fh:
    fh.write("Meter ID,Reading,Floor\n"); [fh.write(f"MTR-{i % 12:03d},{v},{1 + i % 12}\n") for i, v in enumerate(valid.iloc[:2000].values) if v == v]
with open(os.path.join(OUT, "INVALID_5_no_numbers.csv"), "w") as fh:
    fh.write("Date Time,Status\n"); [fh.write(f"{t:%Y-%m-%d %H:%M},{'OK' if i % 50 else 'FAULT'}\n") for i, t in enumerate(valid.index[:24 * 90])]
write_hourly(pd.Series(412.5, index=valid.index[:24 * 120]), os.path.join(OUT, "INVALID_6_frozen_meter.csv"))
try:
    from openpyxl import Workbook
    wb = Workbook(); ws = wb.active; ws.append(["Date Time", "Load (kW)"]); [ws.append([t.to_pydatetime(), float(v)]) for t, v in valid.iloc[:24 * 60].items() if v == v]; wb.save(os.path.join(OUT, "INVALID_7_excel_file.xlsx"))
except ImportError:
    print("openpyxl not installed: skipped INVALID_7_excel_file.xlsx (pip install openpyxl)")

# ---------------------------------------------------------------- numbers for the settings sheet
v = hourly.dropna()                                   # statistics of the CLEAN series (without the deliberate faults)
mask = (idx.dayofweek < 5) & (~np.isin(idx.normalize(), list(hol_days))) & (idx.hour >= 14) & (idx.hour < 22)
shares = {k: float(p[mask].sum() / sum(q[mask].sum() for q in parts.values()) * 100) for k, p in parts.items()}
last = idx[-1]; closure = (last.normalize() + pd.Timedelta(days=3)); closure += pd.Timedelta(days=max(0, 7 - closure.dayofweek) % 7 if closure.dayofweek >= 5 else 0)
hol_in = {k: v_ for k, v_ in HOLIDAYS.items() if idx[0].normalize() <= pd.Timestamp(k) <= last}
md = f"""# Building settings for the presentation — "Menara Contoh" (synthetic)

| Field on the Setup page | Enter |
|---|---|
| Building name | Menara Contoh |
| Your first name | (any) |
| Building type | Office tower |
| Floor area (m²) | 24,000 |
| Rest days | Saturday, Sunday (GridCast detects these from the data) |
| Tariff | Medium Voltage ToU (RP4) — peak 2 PM–10 PM, Mon–Fri |
| Fuel adjustment AFA (sen/kWh) | 3.61 (default) |
| Other charges (%) | 0 |
| Peak uplift for 30-min peaks (%) | leave as filled in automatically with the 30-minute file (about 1.9); for the hourly file leave 0 or type 3 |
| Load you could shift or switch off (kW) | 130 (GridCast fills in 10% of your highest demand automatically) |
| What-if lever shares (measured in the simulation, weekdays 2–10 PM) | Aircond {shares['Aircond']:.0f}% · Lighting {shares['Lighting']:.0f}% · Equipment {shares['Plug & equipment']:.0f}% · EV chargers and pumps: switch off |

Data period: {idx[0]:%d %b %Y} → {last:%d %b %Y} ({len(idx)//24} days). Last reading: {last:%A %d %B %Y}, 23:00. Statistics: mean {v.mean():.0f} kW, highest hourly {v.max():.0f} kW, lowest {v.min():.0f} kW.

Meter faults deliberately placed in the VALID files (GridCast should find and fix them): {'; '.join(fault_log)}.

**Planned-closure scenario (for the "future holidays" demo):** add **{closure:%A %d %B %Y}** as a holiday, re-train, and open the Forecast page — that day should drop to a rest-day level.

Public holidays inside the data (the VALID files show the dips; GridCast should list them under "These weekdays look like closures" — click "Treat them as holidays"):
""" + "\n".join(f"- {pd.Timestamp(k):%a %d %b %Y} — {n}" for k, n in sorted(hol_in.items())) + """

These come from the official 2026 Malaysian federal calendar and published lists. Hari Raya and replacement days are set by the government / moon sighting — double-check against the official calendar before quoting them.
"""
open(os.path.join(OUT, "building_settings.md"), "w").write(md)
print(f"data {idx[0]:%Y-%m-%d} → {last:%Y-%m-%d} | mean {v.mean():.0f} kW, peak {v.max():.0f} kW, floor {v.min():.0f} kW | shares {shares}")
print("closure date to demo:", f"{closure:%Y-%m-%d (%A)}"); print("files:", sorted(os.listdir(OUT)))
