"""Browser check: the server answers /api/health but XGBoost training fails midway -> the app must switch to the built-in model and say so.
    python server/gridcast_server.py --port 8703 &   python tests/xgb_fallback_browser.py http://localhost:8703"""
import sys, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8703"
with sync_playwright() as pw:
    b = pw.chromium.launch(); pg = b.new_page(viewport={"width": 1280, "height": 900})
    pg.route("**/api/train*", lambda r: r.fulfill(status=500, body='{"error":"simulated failure"}', content_type="application/json"))
    pg.goto(BASE + "/?fresh"); time.sleep(1.5)
    pg.get_by_role("button", name="Use this demo").first.click() if pg.get_by_role("button", name="Use this demo").count() else None
    time.sleep(0.5)
    pg.get_by_role("button", name="Train and start").click()
    ok = False
    for _ in range(120):
        if pg.get_by_role("button", name="Open the dashboard →").count(): ok = True; break
        time.sleep(0.5)
    txt = pg.inner_text("body")
    res = ok and "Backup model in use" in txt and "could not train XGBoost" in txt
    print(("PASS" if res else "FAIL") + "  failed XGBoost training -> app falls back to the built-in model and tells the user", "| trained:", ok)
    b.close(); sys.exit(0 if res else 1)
