#!/usr/bin/env python3
"""GridCast local server (localhost only).

1. Serves the web app in ../public (same headers as vercel.json, so CSP problems show up early).
2. Trains the forecasting models with XGBoost for the app:  POST /api/train   (and GET /api/health).

The app sends the already-encoded feature matrix and target (the same ones the built-in browser model would learn from).
XGBoost trains on them and the server sends the trained trees back in the app's own tree format, so the browser can
predict instantly (including the recursive 7-day path) without a network call per hour.
If this server is not running, or XGBoost is not installed, the app falls back to its built-in model and says so on screen.

Run:  python server/gridcast_server.py          (default port 8000, address 127.0.0.1)
Needs: numpy and xgboost  (pip install -r server/requirements.txt)
"""
import argparse, http.server, json, os, pathlib, re, sys, time
from urllib.parse import urlparse, parse_qs

try:
    import numpy as np
    import xgboost as xgb
except Exception:
    np = None                      # the server still serves the app; /api/health tells the app XGBoost is missing
    xgb = None

ROOT = pathlib.Path(__file__).resolve().parent.parent
MAX_BODY = 160 * 1024 * 1024           # bytes
MAX_ROWS, MAX_COLS = 2_000_000, 64

# Hyper-parameters the app may set (all clamped). Defaults = the XGBoost settings used in the research benchmark.
LIMITS = {"trees": (1, 2000, 600), "lr": (0.001, 1.0, 0.05), "depth": (1, 12, 6), "subsample": (0.1, 1.0, 0.8),
          "colsample": (0.1, 1.0, 0.8), "lambda": (0.0, 100.0, 1.0), "minchild": (0.0, 1000.0, 1.0), "seed": (0, 2**31 - 1, 42)}


def clean_params(q):
    out = {}
    for k, (lo, hi, dflt) in LIMITS.items():
        try:
            v = float(q.get(k, [dflt])[0])
        except (TypeError, ValueError):
            v = dflt
        if v != v:
            v = dflt
        out[k] = min(hi, max(lo, v))
    out["trees"], out["depth"], out["seed"] = int(out["trees"]), int(out["depth"]), int(out["seed"])
    return out


def f9(a):
    """float32 array -> list of numbers printed with 9 significant digits (round-trips float32 exactly)."""
    return [float("%.9g" % v) for v in np.asarray(a, dtype=np.float32).tolist()]


def booster_to_trees(bst):
    """Convert an XGBoost booster (squared error) into the app's tree format.
    The app sends a row left when  x <= thr.  XGBoost sends it left when  x < split_condition  (float32 compare),
    so thr = the largest float32 strictly below the split condition, and the app compares Math.fround(x)."""
    raw = json.loads(bytes(bst.save_raw(raw_format="json")))
    gb = raw["learner"]["gradient_booster"]["model"]
    cfg = json.loads(bst.save_config())
    base = cfg["learner"]["learner_model_param"]["base_score"]
    base = float(str(base).strip("[]").split(",")[0])
    trees = []
    for t in gb["trees"]:
        left = np.asarray(t["left_children"], dtype=np.int64)
        right = np.asarray(t["right_children"], dtype=np.int64)
        idx = np.asarray(t["split_indices"], dtype=np.int64)
        cond = np.asarray(t["split_conditions"], dtype=np.float32)
        leaf = left < 0
        thr = np.nextafter(cond, np.float32(-np.inf))
        trees.append({"feat": np.where(leaf, -1, idx).tolist(), "thr": f9(np.where(leaf, 0, thr)),
                      "left": left.tolist(), "right": right.tolist(), "val": f9(np.where(leaf, cond, 0))})
    return base, trees


def train_xgb(n, p, params, body, _return_booster=False):
    """body = float32 Z (n*p, row-major) followed by float32 target (n). Returns a JSON-able dict."""
    if xgb is None or np is None:
        raise RuntimeError("xgboost is not installed")
    need = (n * p + n) * 4
    if len(body) != need:
        raise ValueError(f"body is {len(body)} bytes, expected {need}")
    arr = np.frombuffer(body, dtype="<f4")
    Z, y = arr[: n * p].reshape(n, p), arr[n * p:]
    if not (np.isfinite(Z).all() and np.isfinite(y).all()):
        raise ValueError("matrix contains NaN or infinite values")
    base = float(y.mean())
    t0 = time.time()
    dm = xgb.DMatrix(Z, label=y)
    bst = xgb.train({"objective": "reg:squarederror", "eta": params["lr"], "max_depth": params["depth"], "subsample": params["subsample"],
                     "colsample_bytree": params["colsample"], "lambda": params["lambda"], "min_child_weight": params["minchild"],
                     "tree_method": "hist", "seed": params["seed"], "base_score": base, "nthread": max(1, (os.cpu_count() or 2)), "verbosity": 0},
                    dm, num_boost_round=params["trees"])
    secs = time.time() - t0
    base_out, trees = booster_to_trees(bst)
    out = {"base": base_out, "trees": trees, "p": p, "f32": True, "engine": {"name": "XGBoost", "version": xgb.__version__}, "trainSeconds": round(secs, 2)}
    return (out, bst) if _return_booster else out


def load_headers():
    try:
        return json.load(open(ROOT / "vercel.json"))["headers"]
    except Exception:
        return []


class Handler(http.server.SimpleHTTPRequestHandler):
    server_version = "GridCastLocal"
    rules = load_headers()
    port = 8000

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT / "public"), **k)

    # ---- safety: only answer requests addressed to this computer (blocks DNS-rebinding from other web sites)
    def _host_ok(self):
        host = (self.headers.get("Host") or "").split(":")[0].lower()
        return host in ("localhost", "127.0.0.1", "[::1]")

    def _origin_ok(self):
        o = self.headers.get("Origin")
        if not o:
            return True
        h = urlparse(o).hostname or ""
        return h in ("localhost", "127.0.0.1", "::1") and (urlparse(o).port or 80) == self.port

    def end_headers(self):
        path = self.path.split("?")[0]
        for r in self.rules:
            if re.fullmatch(r["source"].replace("(.*)", ".*"), path):
                for hd in r["headers"]:
                    if hd["key"].lower() != "cache-control":
                        self.send_header(hd["key"], hd["value"])
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, code, obj):
        data = json.dumps(obj, separators=(",", ":")).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if not self._host_ok():
            return self._json(403, {"error": "bad host"})
        if urlparse(self.path).path == "/api/health":
            return self._json(200, {"ok": xgb is not None and np is not None, "xgboost": getattr(xgb, "__version__", None), "numpy": getattr(np, "__version__", None),
                                    "maxRows": MAX_ROWS, "maxCols": MAX_COLS})
        return super().do_GET()

    def do_POST(self):
        if not self._host_ok() or not self._origin_ok():
            return self._json(403, {"error": "bad host or origin"})
        u = urlparse(self.path)
        if u.path != "/api/train":
            return self._json(404, {"error": "not found"})
        try:
            q = parse_qs(u.query)
            n, p = int(q["n"][0]), int(q["p"][0])
            if not (1 <= n <= MAX_ROWS and 1 <= p <= MAX_COLS):
                raise ValueError("matrix size out of range")
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > MAX_BODY:
                raise ValueError("bad body size")
            body = self.rfile.read(length)
            out = train_xgb(n, p, clean_params(q), body)
            self._json(200, out)
        except Exception as e:                                       # a clear message back to the app, which then falls back
            self._json(400, {"error": f"{type(e).__name__}: {e}"})

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            sys.stderr.write("[GridCast] " + (fmt % args) + "\n")


def main():
    ap = argparse.ArgumentParser(description="GridCast local server")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--bind", default="127.0.0.1")
    a = ap.parse_args()
    Handler.port = a.port
    srv = http.server.ThreadingHTTPServer((a.bind, a.port), Handler)
    print(f"GridCast is running at http://localhost:{a.port}   (XGBoost {'%s' % xgb.__version__ if xgb else 'NOT installed: the app will use its built-in backup model'})")
    print("Keep this window open while you present. Press Ctrl+C to stop.")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
