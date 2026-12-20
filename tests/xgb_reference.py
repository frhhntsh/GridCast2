"""Helper for tests/xgb_end_to_end.mjs: trains XGBoost on a matrix file the way the server does and writes the converted model
plus XGBoost's own predictions, so the JavaScript evaluator can be compared with them.
usage: python tests/xgb_reference.py <matrix.bin> <n> <p> <out.json>"""
import sys, json, pathlib
import numpy as np
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "server"))
import gridcast_server as g
import xgboost as xgb
binf, n, p, outf = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
body = open(binf, "rb").read()
out, bst = g.train_xgb(n, p, g.clean_params({}), body, _return_booster=True)
Z = np.frombuffer(body, dtype="<f4")[: n * p].reshape(n, p)
ref = bst.predict(xgb.DMatrix(Z))
json.dump({"model": out, "ref": ref.astype(float).tolist()}, open(outf, "w"))
