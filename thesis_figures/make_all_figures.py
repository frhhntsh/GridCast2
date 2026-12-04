"""One command to regenerate EVERY thesis figure:   python thesis_figures/make_all_figures.py
Order: SEWA (demo dataset) → CU-BEMS (Bangkok office) → BDG2 (100 buildings). Takes about a minute.
Each folder gets figures/*.png (300 dpi) + captions.md (thesis-ready captions with the numbers) + CSV tables."""
import subprocess, sys
from pathlib import Path
here = Path(__file__).resolve().parent
for script in ["sewa/visualization.py", "sewa/feature_importance.py", "cubems/make_cubems_figures.py", "bdg2/make_bdg2_figures.py"]:
    print(f"\n=== {script} ===", flush=True)
    r = subprocess.run([sys.executable, str(here / script)])
    if r.returncode: sys.exit(f"{script} failed (see the message above)")
print("\nEverything regenerated.")
