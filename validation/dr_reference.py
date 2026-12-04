"""Reference demand-response engine (identical to the one the web app uses; cross-checked in tests/engine_check.py)."""
import numpy as np


def _shave(day, mask, max_kw, target_kwh=None, cap_kw=None):
    """Reduction (kW) per hour inside `mask`. Either flatten the highest hours until
    `target_kwh` is removed, or clip everything above `cap_kw`. Each hour is limited to `max_kw`."""
    red = np.zeros_like(day)
    idx = np.flatnonzero(mask)
    if len(idx) == 0 or max_kw <= 0:
        return red
    x = day[idx]
    if cap_kw is not None:
        r = np.minimum(max_kw, np.maximum(0.0, x - cap_kw))
    else:
        def removed(level):
            return np.minimum(max_kw, np.maximum(0.0, x - level)).sum()
        lo, hi = x.min() - max_kw - 1.0, x.max()
        if removed(lo) <= target_kwh:       # cannot reach the target -> shave as much as possible
            level = lo
        else:
            for _ in range(60):
                mid = (lo + hi) / 2
                if removed(mid) > target_kwh:
                    lo = mid
                else:
                    hi = mid
            level = hi
        r = np.minimum(max_kw, np.maximum(0.0, x - level))
    red[idx] = r
    return red


def _fill(day, mask, energy_kwh, max_kw, ceiling):
    """Add `energy_kwh` into the lowest hours of `mask` (valley filling), never above `ceiling`."""
    add = np.zeros_like(day)
    idx = np.flatnonzero(mask)
    if len(idx) == 0 or energy_kwh <= 0 or max_kw <= 0:
        return add
    x = day[idx]

    def added(level):
        return np.minimum(max_kw, np.maximum(0.0, np.minimum(level, ceiling) - x)).sum()

    if added(ceiling) <= energy_kwh:
        level = ceiling
    else:
        lo, hi = x.min(), ceiling
        for _ in range(60):
            mid = (lo + hi) / 2
            if added(mid) < energy_kwh:
                lo = mid
            else:
                hi = mid
        level = hi
    add[idx] = np.minimum(max_kw, np.maximum(0.0, np.minimum(level, ceiling) - x))
    return add




def apply_dr(load_kw, sdate, month_ord, pmask, md_mask, strategy, shift_kw,
             duration_h, rebound_pct, cap_pct):
    """Apply one strategy on every day. Returns (optimised load, stats)."""
    out = load_kw.copy()
    stats = {"shaved_kWh": 0.0, "recovered_kWh": 0.0, "unrecovered_kWh": 0.0}
    # Tariffs whose MD counts every hour (C1/E1): shave the day's highest hours and refill its valleys.
    # Peak/off-peak tariffs (C2/E2): shave inside the peak period, recover in the off-peak period.
    flat = bool(md_mask.all())
    md_ref = {m: load_kw[(month_ord == m) & md_mask].max() for m in np.unique(month_ord)
              if ((month_ord == m) & md_mask).any()}
    for d in np.unique(sdate):
        idx = np.flatnonzero(sdate == d)
        shave_ok = np.ones(len(idx), dtype=bool) if flat else pmask[idx]
        if not shave_ok.any():
            continue
        day = load_kw[idx]
        if strategy == "MD capping":
            cap = md_ref.get(month_ord[idx][0], day.max()) * (1 - cap_pct / 100.0)
            red = _shave(day, shave_ok, shift_kw, cap_kw=cap)
        else:
            red = _shave(day, shave_ok, shift_kw, target_kwh=shift_kw * duration_h)
        shaved = red.sum()
        add = np.zeros_like(day)
        if strategy != "Peak curtailment" and shaved > 0:
            need = shaved * (1 + rebound_pct / 100.0)
            fill_ok = (red == 0) if flat else ~pmask[idx]
            ceiling = (day - red).max() if flat else day.max()
            add = _fill(day - red, fill_ok, need, shift_kw, ceiling=ceiling)
            stats["recovered_kWh"] += add.sum()
            stats["unrecovered_kWh"] += max(0.0, need - add.sum())
        out[idx] = day - red + add
        stats["shaved_kWh"] += shaved
    return out, stats
