# Building settings for the presentation — "Menara Contoh" (synthetic)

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
| What-if lever shares (measured in the simulation, weekdays 2–10 PM) | Aircond 40% · Lighting 13% · Equipment 15% · EV chargers and pumps: switch off |

Data period: 08 Dec 2025 → 07 Dec 2026 (365 days). Last reading: Monday 07 December 2026, 23:00. Statistics: mean 487 kW, highest hourly 1267 kW, lowest 229 kW.

Meter faults deliberately placed in the VALID files (GridCast should find and fix them): 5-hour communication gap on 21 Mar 2026 (no rows); 3 zero readings (meter dropout) on 29 Jul 2026; 1 spike (x6) at 17 Sep 2026 11:00.

**Planned-closure scenario (for the "future holidays" demo):** add **Thursday 10 December 2026** as a holiday, re-train, and open the Forecast page — that day should drop to a rest-day level.

Public holidays inside the data (the VALID files show the dips; GridCast should list them under "These weekdays look like closures" — click "Treat them as holidays"):
- Thu 25 Dec 2025 — Christmas Day
- Thu 01 Jan 2026 — New Year's Day
- Mon 02 Feb 2026 — Federal Territory Day / Thaipusam (replacement)
- Tue 17 Feb 2026 — Chinese New Year
- Wed 18 Feb 2026 — Chinese New Year (day 2)
- Mon 23 Mar 2026 — Hari Raya Aidilfitri (replacement)
- Fri 01 May 2026 — Labour Day
- Wed 27 May 2026 — Hari Raya Aidiladha
- Mon 01 Jun 2026 — Agong's Birthday
- Wed 17 Jun 2026 — Awal Muharram
- Tue 25 Aug 2026 — Maulidur Rasul
- Mon 31 Aug 2026 — National Day
- Wed 16 Sep 2026 — Malaysia Day
- Mon 09 Nov 2026 — Deepavali (replacement)

These come from the official 2026 Malaysian federal calendar and published lists. Hari Raya and replacement days are set by the government / moon sighting — double-check against the official calendar before quoting them.
