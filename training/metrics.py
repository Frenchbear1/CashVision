import numpy as np
VAL = [1, 5, 10, 20, 50, 100, .01, .05, .10, .25]
def match(dets, gt, S=512):
    """Greedy match on anchor distance + corner error. Returns [(det, gt row index)]."""
    used, out = set(), []
    for i, d in enumerate(dets):
        best, bj = 1e9, -1
        for j, g in enumerate(gt):
            if j in used or (g[0] >= 6) != (d["cls"] >= 6): continue
            q = g[4:12].reshape(4, 2); L = max(np.linalg.norm(q[1] - q[0]), 1)
            ad = np.hypot(d["x"] - g[1], d["y"] - g[2]) / L
            ce = np.linalg.norm(d["quad"] - q, axis=1).mean() / L
            if g[0] < 6: ce = min(ce, np.linalg.norm(d["quad"] - np.roll(q, 2, 0), axis=1).mean() / L)
            if ce < .25 and ad < .5 and ce + .3 * ad < best: best, bj = ce + .3 * ad, j
        if bj >= 0: used.add(bj); out.append((i, bj, best))
    return out
def new(): return dict(tp=0, fp=0, fn=0, cls=0, exact=0, total=0, scenes=0, corner=[])
def update(m, dets, gt):
    real, ign = gt[gt[:, 12] == 0], gt[gt[:, 12] == 1]
    ma = match(dets, np.concatenate([real, ign])); n = len(real)
    hit = [(i, j, c) for i, j, c in ma if j < n]; skip = len(ma) - len(hit)
    m["tp"] += len(hit); m["fp"] += len(dets) - len(ma); m["fn"] += n - len(hit)
    ok = sum(dets[i]["cls"] == int(real[j][0]) for i, j, _ in hit); m["cls"] += ok
    m["scenes"] += 1; exact = len(hit) == n and len(dets) - skip == n; m["exact"] += exact; m["total"] += exact and ok == n
def report(m):
    t = max(m["tp"], 1)
    return dict(precision=m["tp"] / max(t + m["fp"], 1), recall=m["tp"] / max(t + m["fn"], 1), denom_acc=m["cls"] / t, exact_count=m["exact"] / max(m["scenes"], 1), exact_total=m["total"] / max(m["scenes"], 1), items=m["tp"] + m["fn"], scenes=m["scenes"])
