"""Reference decoder, mirrored by app/src/vision/decode.ts."""
import numpy as np
def decode(o, thr=.3, stride=8, max_n=300):
    """o: (20,H,W) logits -> list of dicts sorted by score."""
    s = 1 / (1 + np.exp(-o[0])); H, W = s.shape
    p = np.pad(s, 1, constant_values=-1)
    mx = np.max([p[1 + dy:H + 1 + dy, 1 + dx:W + 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)], 0)
    ys, xs = np.where((s >= mx) & (s > thr))
    out = []
    for k in np.argsort(-s[ys, xs])[:max_n]:
        y, x = ys[k], xs[k]; l = o[1:11, y, x]; e = np.exp(l - l.max()); e /= e.sum()
        cx, cy = x * stride + (stride - 1) / 2, y * stride + (stride - 1) / 2
        q = o[11:19, y, x].reshape(4, 2) * 64 + [cx, cy]
        c = int(e.argmax())
        d = dict(score=float(s[y, x]), cls=c, p=float(e[c]), probs=e, x=cx, y=cy, quad=q, vis=float(1 / (1 + np.exp(-o[19, y, x]))))
        if not any(dup(d, u) for u in out): out.append(d)
    return out
def dup(a, b):
    if (a["cls"] >= 6) != (b["cls"] >= 6): return False
    L = max(np.linalg.norm(b["quad"][1] - b["quad"][0]), 1)
    if a["cls"] >= 6: return np.hypot(a["x"] - b["x"], a["y"] - b["y"]) < .35 * L
    e = min(np.linalg.norm(a["quad"] - b["quad"], axis=1).mean(), np.linalg.norm(a["quad"] - np.roll(b["quad"], 2, 0), axis=1).mean())
    return e < .035 * L
