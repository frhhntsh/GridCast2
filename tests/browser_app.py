"""End-to-end browser test of the GridCast app (upload your own data → train in the browser → forecast → plan).

    python tests/serve_like_vercel.py 8702 &        # serves public/ with the headers (incl. CSP) from vercel.json
    python tests/browser_app.py http://localhost:8702

Needs:  pip install playwright && playwright install chromium
"""
import datetime as dt, json, os, re, sys, tempfile, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8702"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails, msgs = [], []


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name + (f"  — {detail}" if detail else ""))
    if not ok:
        fails.append(name)


# ---- test files made from the real Bangkok-office demo data
demo = [d for d in json.load(open(os.path.join(ROOT, "public", "data", "demo_datasets.json")))["datasets"] if d["id"] == "cubems"][0]
tmp = tempfile.mkdtemp()
def write(name, lines):
    p = os.path.join(tmp, name); open(p, "w").write("\n".join(lines)); return p
t0 = dt.datetime(2019, 1, 1)
good = write("my_building.csv", ["timestamp,load_kw"] + [f"{(t0 + dt.timedelta(hours=i)).strftime('%Y-%m-%d %H:%M')},{v}" for i, v in enumerate(demo["values"][4000:4000 + 24 * 120]) if v is not None])
kwh30 = write("meter_export_30min.csv", ["Date and Time,Active Energy (kWh)"] + [f"{(t0 + dt.timedelta(hours=i, minutes=30 * q)).strftime('%d/%m/%Y %H:%M')},{'' if v is None else round(v / 2, 3)}" for i, v in enumerate(demo["values"][4000:4000 + 24 * 120]) for q in (1, 2)])
short = write("short.csv", ["timestamp,kw"] + [f"2024-01-01 {i % 24:02d}:00,{100 + i}" for i in range(20)])
daily = write("daily.csv", ["date,kw"] + [f"2024-{1 + i // 28:02d}-{1 + i % 28:02d},{500 + i}" for i in range(120)])
excel = write("data.xlsx", ["not really excel"])


def new_page(browser, ctx=None):
    ctx = ctx or browser.new_context(viewport={"width": 1440, "height": 1000}, accept_downloads=True)
    pg = ctx.new_page()
    pg.on("console", lambda m: msgs.append((m.type, m.text)) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: msgs.append(("pageerror", str(e))))
    return ctx, pg


def wait_train(pg, secs=150):
    t = time.time()
    while time.time() - t < secs:
        if pg.locator(".sticker", has_text="Model ready").count() or pg.locator(".strip").count() == 0 and pg.locator(".hero-num").count():
            return True
        if pg.locator(".bad-callout").count() and "could not" in pg.locator(".bad-callout").first.inner_text().lower():
            return False
        time.sleep(0.7)
    return False


def nav(pg, name):
    pg.locator(".nav button", has_text=name).first.click(); time.sleep(0.9)


with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox"])
    ctx, pg = new_page(browser)
    pg.goto(BASE, wait_until="networkidle"); time.sleep(1.0)
    check("first visit opens the Setup page", "Set up your building" in pg.locator("h2").first.inner_text())
    check("Setup offers both upload and a demo building", pg.locator("#fileIn").count() == 1 and "demo building" in pg.locator("body").inner_text().lower())

    # ---------------------------------------------------------------- upload errors
    for label, path, expect in [("too few rows", short, "fewer than 50 rows"), ("Excel file", excel, "Save As"), ]:
        pg.set_input_files("#fileIn", path); time.sleep(1.2)
        check(f"clear message for {label}", expect.lower() in pg.locator(".bad-callout").first.inner_text().lower() if pg.locator(".bad-callout").count() else False)
    pg.set_input_files("#fileIn", daily); time.sleep(1.0)
    pg.get_by_role("button", name="Read and check the data").click(); time.sleep(1.0)
    check("daily data is refused with a plain explanation", "hourly data or finer" in pg.locator(".bad-callout").first.inner_text())

    # ---------------------------------------------------------------- upload success (30-min kWh, DD/MM/YYYY, end-stamped)
    pg.set_input_files("#fileIn", kwh30); time.sleep(1.5)
    mapped = pg.locator("select.sel").evaluate_all("els => els.map(e => e.value)")
    check("columns, unit and date order are detected", "kWh" in mapped and "dmy" in mapped, str(mapped))
    pg.locator("select.sel").nth(3).select_option("end"); time.sleep(0.4)
    pg.get_by_role("button", name="Read and check the data").click(); time.sleep(1.5)
    txt = pg.locator("body").inner_text()
    check("data summary shown (30-minute readings → hours, days, completeness)", "30-minute readings" in txt and "days with usable data" in txt)
    check("stale-data warning for an old export", "Your data ends" in txt or "days old" in txt)
    pg.get_by_role("button", name="Use this data").click(); time.sleep(1.0)
    check("data accepted", "Using " in pg.locator("body").inner_text())
    pg.locator("input[type=text]").first.fill("Menara Uji"); pg.locator("input[type=text]").first.press("Tab"); time.sleep(0.4)
    # holidays: add one future date
    pg.locator("input[type=date]").last.fill("2025-12-25"); pg.get_by_role("button", name="Add").click(); time.sleep(0.5)
    check("a future holiday can be added", "2025-12-25" in pg.locator("body").inner_text())
    pg.get_by_role("button", name="Train and start").click(); t_ = time.time(); time.sleep(0.6)
    check("heavy visual effects are paused while the model trains", pg.evaluate("document.body.classList.contains('training')"))
    ok = False
    while time.time() - t_ < 150:
        if pg.get_by_role("button", name="Open the dashboard →").count(): ok = True; break
        time.sleep(0.8)
    check("model trains in the browser (Web Worker, under the CSP)", ok, f"{time.time() - t_:.1f}s")
    check("model verdict is shown", pg.locator(".sticker").count() >= 1)
    want = os.environ.get("EXPECT_ENGINE", "xgboost")          # xgboost = served by server/gridcast_server.py;  builtin = plain static server (backup path)
    txt = pg.inner_text("body")
    if want == "xgboost":
        check("the model that was trained is XGBoost (named on screen)", "Model: XGBoost" in txt and "Backup model in use" not in txt, re.findall(r"Model: XGBoost [\d.]+", txt)[:1])
    else:
        check("without the server the built-in backup model is used and says so", "Backup model in use" in txt and "not running" in txt)
    pg.get_by_role("button", name="Open the dashboard →").click(); time.sleep(1.5)
    check("glass effects are restored after training", not pg.evaluate("document.body.classList.contains('training')"))

    # ---------------------------------------------------------------- every page
    check("Now: next-hour forecast and range", "kW expected" in pg.locator(".hero").inner_text() and "Likely between" in pg.locator(".hero").inner_text())
    check("Now: header uses the building name", "Menara Uji" in pg.locator("body").inner_text())
    nav(pg, "Forecast"); t = pg.locator("body").inner_text().lower()
    check("Forecast: 7-day outlook and day-by-day table (no technical accuracy table)", "7-day outlook" in t and "day by day" in t and "how far to trust it" not in t and "typical error" not in t)
    nav(pg, "Usage"); check("Usage page renders history", "your usage" in pg.locator("body").inner_text().lower())
    nav(pg, "Bills"); t = pg.locator("body").inner_text().lower()
    check("Bills: projected bill, itemised, tariff comparison", "projected bill" in t and "which tariff fits" in t)
    nav(pg, "What-if"); t = pg.locator("body").inner_text().lower()
    check("What-if: forward-looking scope toggle (rest of month / typical month)", "rest of this month" in t and "a typical full month" in t)
    check("What-if: five levers", pg.locator(".lever").count() == 5)
    seg_ratio = pg.evaluate("(() => { const s = document.querySelector('.field .seg'); const c = s.closest('.card'); return s.getBoundingClientRect().width / c.getBoundingClientRect().width; })()")
    check("toggles are only as wide as their buttons (no stretched empty bar)", seg_ratio < 0.6, f"{seg_ratio:.2f} of the card width")
    pg.get_by_role("button", name="Everything together").click(); time.sleep(1.0)
    check("What-if: combined levers + per-lever table", pg.locator(".lever.on").count() == 5 and "where it comes from" in pg.locator("body").inner_text().lower())
    pg.get_by_role("button", name="A typical full month").first.click(); time.sleep(1.0)
    check("What-if: switching to a typical month recalculates", "typical" in pg.locator("body").inner_text().lower())
    nav(pg, "Savings"); check("Savings: three ways + result", pg.locator(".pick").count() == 3 and "step 3" in pg.locator("body").inner_text().lower())
    INK = """() => [...document.querySelectorAll('canvas')].map(c => { const b = document.createElement('canvas'); b.width = c.width; b.height = c.height; return +(c.toDataURL().length / Math.max(1, b.toDataURL().length)).toFixed(1); })"""
    for page_name, required in [("Now", 1), ("Forecast", 1), ("Usage", 1), ("Bills", 0), ("What-if", 2), ("Savings", 2)]:
        nav(pg, page_name); time.sleep(1.4); ink = pg.evaluate(INK)
        check(f"charts are drawn on the {page_name} page ({len(ink)} chart{'s' if len(ink) != 1 else ''})", len(ink) >= required and all(r > 1.5 for r in ink), str(ink))
    check("no chart shows an error message", "could not be drawn" not in pg.locator("body").inner_text())
    nav(pg, "Now"); check("panels holding a chart are not animated", pg.locator(".reveal canvas").count() == 0 and pg.locator(".card:has(canvas).reveal").count() == 0)
    nav_names = pg.locator(".nav button").all_inner_texts()
    check("navigation has exactly the seven user pages (no Model & evidence page)", nav_names == ["Setup", "Now", "Forecast", "Usage", "Bills", "What-if", "Savings"], str(nav_names))
    check("no technical jargon on screen (CV(RMSE), ASHRAE, back-test)", not any(w in pg.locator("body").inner_text() for w in ["CV(RMSE)", "ASHRAE", "back-test", "backtest"]))
    with pg.expect_download(timeout=5000) as d:
        nav(pg, "Bills"); pg.get_by_role("button", name="Download as CSV").click()
    check("CSV download works under CSP", d.value.suggested_filename.endswith(".csv"))

    # ---------------------------------------------------------------- footer, tab icon, animation
    foot = " ".join(pg.locator("footer").inner_text().split())
    check("footer text is exactly the requested wording", foot == "GridCast.my — AI load forecasting & demand-response decision support for Malaysian commercial buildings. Forecasts are estimates with a stated range. Tariff: TNB RP4 (from 1 Jul 2025). GridCast gives advice only and never switches equipment.", foot[:120])
    icons = pg.evaluate("[...document.querySelectorAll('link[rel~=icon], link[rel=apple-touch-icon]')].map(l => l.getAttribute('href'))")
    check("tab icon links point to new, cache-busted files", len(icons) >= 3 and all("?v=" in i for i in icons), str(icons))
    svg = pg.context.request.get(BASE + "/assets/logo.svg?v=3"); png = pg.context.request.get(BASE + "/assets/favicon-32.png?v=3"); ico = pg.context.request.get(BASE + "/favicon.ico?v=3")
    check("icon files are served and the SVG is the new G logo", svg.ok and png.ok and ico.ok and "M33.8 17.1" in svg.text() and len(svg.text()) < 20000)
    res = pg.evaluate("""async () => { const btn = [...document.querySelectorAll('.nav button')].find(b => b.textContent === 'Bills'); btn.click();
        await new Promise(r => setTimeout(r, 90));
        const early = { n: document.querySelectorAll('.reveal').length, minOp: Math.min(...[...document.querySelectorAll('.reveal')].map(e => +getComputedStyle(e).opacity)), num: document.querySelector('.hero-num').textContent };
        await new Promise(r => setTimeout(r, 1700));
        const late = { minOp: Math.min(...[...document.querySelectorAll('.reveal')].map(e => +getComputedStyle(e).opacity)), num: document.querySelector('.hero-num').textContent };
        return { early, late }; }""")
    check("page opens with a staggered fade-in (blocks start transparent, end fully visible)", res["early"]["n"] >= 4 and res["early"]["minOp"] < 0.99 and res["late"]["minOp"] == 1, str(res["early"]["minOp"]))
    check("headline number counts up and ends on the exact value", res["early"]["num"] != res["late"]["num"] and re.fullmatch(r"RM\s?[\d,]+", res["late"]["num"].replace("\u00a0", " ")) is not None, f"{res['early']['num']} -> {res['late']['num']}")
    pg.locator(".nav button", has_text="What-if").first.click(); time.sleep(2.2); n0 = pg.locator(".lever.on").count()
    pg.get_by_role("button", name="Everything together").click(); time.sleep(0.5)
    check("changing a scenario does not replay the entrance animation", pg.locator(".reveal").count() == 0)
    rctx = browser.new_context(viewport={"width": 1440, "height": 1000}, reduced_motion="reduce"); rpg = rctx.new_page(); rpg.goto(BASE + "/?fresh", wait_until="networkidle"); time.sleep(1.0)
    check("reduced-motion setting turns all animation off", rpg.locator(".reveal").count() == 0 and rpg.evaluate("getComputedStyle(document.body, '::before').animationName") == "none")
    rctx.close()

    # ---------------------------------------------------------------- session restore
    pg.reload(wait_until="networkidle"); time.sleep(1.0)
    check("reload restores the uploaded building and goes to the dashboard", "Menara Uji" in pg.locator("body").inner_text() and pg.locator(".nav button.on", has_text="Now").count() == 1)
    ok = False; t_ = time.time()
    while time.time() - t_ < 90:
        if pg.locator(".hero-num").count(): ok = True; break
        time.sleep(0.8)
    check("model is re-trained automatically after reload", ok, f"{time.time() - t_:.1f}s")
    ctx.close()

    # ---------------------------------------------------------------- demo mode
    ctx, pg = new_page(browser); pg.goto(BASE, wait_until="networkidle"); time.sleep(1.0)
    pg.get_by_role("button", name="Use this demo").click(); time.sleep(1.5)
    check("demo building chosen", "demo" in pg.locator("body").inner_text().lower())
    pg.get_by_role("button", name="Train and start").click()
    ok = False; t_ = time.time()
    while time.time() - t_ < 120:
        if pg.get_by_role("button", name="Open the dashboard →").count(): ok = True; break
        time.sleep(0.8)
    check("demo model trains", ok, f"{time.time() - t_:.1f}s"); pg.get_by_role("button", name="Open the dashboard →").click(); time.sleep(1.5)
    check("demo shows the 'present' controls and the demo badge", pg.locator(".clock").count() == 1 and pg.locator(".top .simbadge").count() == 1)
    side0 = " ".join(pg.locator(".side-stack .card").first.inner_text().split())
    check("monthly-peak card says 'Not applicable' (with the reason) outside the peak window", "Not applicable" in side0 and "peak-charge period" in side0 and "—" not in side0, side0[:150])
    pg.locator(".clock select").select_option("13"); pg.get_by_role("button", name="Set present & re-train").click(); s_ = time.time()
    while time.time() - s_ < 120 and not (pg.locator(".hero-num").count() and pg.locator(".strip").count() == 0): time.sleep(0.7)
    time.sleep(2.0); side1 = " ".join(pg.locator(".side-stack .card").first.inner_text().split())
    check("monthly-peak card shows a percentage when the next hour is inside the peak window", re.search(r"\d+%|<1%", side1) is not None and "Not applicable" not in side1, side1[:150])
    before = pg.locator(".clock-read").inner_text(); pg.get_by_role("button", name="+1 day").click(); time.sleep(1.2)
    check("'+1 day' lets time pass without re-training", pg.locator(".clock-read").inner_text() != before and pg.locator(".hero-num").count() == 1)
    nav(pg, "Forecast"); check("demo can show what really happened afterwards", "demo check" in pg.locator("body").inner_text().lower())
    ctx.close()

    # ---------------------------------------------------------------- clean start (?fresh) used by the launchers
    ctx, pg = new_page(browser); pg.goto(BASE, wait_until="networkidle")
    pg.evaluate("localStorage.setItem('gridcast.v3', JSON.stringify({settings: {setupDone: true, building: 'Old building'}, mode: 'demo', demoId: 'sewa', O: 5000}))")
    pg.goto(BASE + "/?fresh", wait_until="networkidle"); time.sleep(1.5)
    check("?fresh forgets the saved building and opens Setup", "Set up your building" in pg.locator("h2").first.inner_text() and "Old building" not in pg.locator("body").inner_text() and pg.locator(".strip").count() == 0)
    check("?fresh is removed from the address (a reload keeps the new setup)", "fresh" not in pg.url)
    pg.evaluate("localStorage.setItem('gridcast.v3', JSON.stringify({settings: {setupDone: true, building: 'Old building'}, mode: 'demo', demoId: 'sewa', O: 5000}))")
    pg.goto(BASE, wait_until="networkidle"); time.sleep(1.5)
    check("without ?fresh the previous building is still resumed", "Old building" in pg.locator("body").inner_text())
    ctx.close()

    # ---------------------------------------------------------------- robustness: corrupted storage must not crash the app
    ctx, pg = new_page(browser); pg.goto(BASE, wait_until="networkidle")
    pg.evaluate("localStorage.setItem('gridcast.v3', JSON.stringify({settings: {tariff: 'oops', holidays: 'x', scn: {levers: 7}, flexKw: -5}, mode: 'upload', data: {y: '!!!notbase64', startMs: 'x'}}))")
    pg.reload(wait_until="networkidle"); time.sleep(1.5)
    check("corrupted saved data → app still opens on Setup", "Set up your building" in pg.locator("h2").first.inner_text())
    ctx.close(); browser.close()

csp = [m for m in msgs if "Content Security Policy" in m[1] or "Refused to" in m[1]]
other = [m for m in msgs if m not in csp and "Failed to load resource" not in m[1]]
check("no CSP violations", not csp, str(csp[:2])); check("no unexpected console errors", not other, str(other[:3]))
print("\n" + ("ALL CHECKS PASSED" if not fails else f"{len(fails)} FAILED: {fails}")); sys.exit(1 if fails else 0)
