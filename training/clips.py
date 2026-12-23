"""Moving scenes with known identities, for measuring the whole pipeline.
usage: python clips.py <raw-dir> <out-dir> <clips-per-kind>
Each clip is <out>/<kind>_<n>/000.jpg ... plus truth.json. Kinds: fan, shuffle, spread, coins, sweep, deal."""
import os
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import json, pickle, sys, cv2, numpy as np
from multiprocessing import Pool
from generate import polite
from scenes import *

W, H, S, N = 480, 640, 640, 75          # rendered on a 640 square, then cropped to 3:4

def render(A, bg, items, light, rng, grip=None):
    """items: dicts with tex, alpha, M (texture to picture)."""
    img = bg.copy(); ids = np.zeros((S, S), np.int16); quads = []
    for k, it in enumerate(items):
        paste_warp(img, ids, it["tex"], it["alpha"], it["M"].astype(np.float32), k + 1, rng, (2, 2, 3, .35), S)
    if grip is not None: finger(img, ids, np.random.default_rng(5), S, *grip)
    img = img * light + rng.standard_normal((S, S, 1)).astype(np.float32) * 3
    x0 = (S - W) // 2; vis = [float((ids[:, x0:x0 + W] == k + 1).sum()) for k in range(len(items))]
    return np.clip(img[:, x0:x0 + W], 0, 255).astype(np.uint8), vis

def place(L, w, h, x, y, a):
    s = L / w; c, d = np.cos(a) * s, np.sin(a) * s
    return np.float32([[c, -d, x], [d, c, y], [0, 0, 1]]) @ np.float32([[1, 0, -w / 2], [0, 1, -h / 2], [0, 0, 1]])

def ease(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)

def clip(a):
    raw, out, kind, n = a; rng = np.random.default_rng([4242, KINDS.index(kind), n]); cv2.setNumThreads(1)
    d = f"{out}/{kind}_{n}"; os.makedirs(d, exist_ok=True)
    if os.path.exists(d + "/truth.json"): return
    bg = background(A, rng, S); light = rng.uniform(.8, 1.15) * np.array([rng.uniform(.85, 1.05), 1, rng.uniform(.95, 1.1)], np.float32)
    bills = kind not in ("coins", "sweep"); items = []
    count = int(dict(fan=rng.integers(3, 11), shuffle=rng.integers(3, 7), spread=rng.integers(3, 9), coins=rng.integers(8, 36), sweep=rng.integers(20, 50), deal=rng.integers(3, 6))[kind])
    for k in range(count):
        if bills:
            c = int(rng.integers(6)); t, al, _ = bend(bill_texture(A, rng, CLASSES[c]), rng, .3 if kind in ("fan", "shuffle") else .1)
        else:
            c = 6 + int(rng.integers(4)); t, al = coin_texture(A, rng, CLASSES[c])
        items.append(dict(c=c, tex=t, alpha=al, w=t.shape[1], h=t.shape[0]))
    mm = rng.uniform(1.5, 2.3); L = dict(fan=rng.uniform(290, 370), shuffle=rng.uniform(230, 300), spread=rng.uniform(170, 220), deal=rng.uniform(260, 340)).get(kind, 0)
    if kind == "spread" or not bills:
        P = []; span = 1.9 if kind == "sweep" else 1
        for it in items:
            r = L * .5 if bills else COIN_MM[CLASSES[it["c"]]] * mm / 2
            for _ in range(400):
                p = np.array([80 + r * .7 + rng.random() * (W * span - r * 1.4), r * .7 + rng.random() * (H - r * 1.4)])
                if all(np.hypot(*(p - q)) > (r + s) * (.62 if bills else 1.02) for q, s in P): break
            P.append((p, r)); it["p"], it["a"], it["L"] = p, rng.uniform(0, 6.28), L if bills else 2 * r
    ph = rng.uniform(0, 6, 8); step = min(rng.uniform(.13, .26), 2.4 / count); off = rng.uniform(-1, 1, (count, 4)); turn = rng.random(count) < .3
    frames = []
    for f in range(N):
        t = f / (N - 1); hand = np.array([np.sin(f / 13 + ph[0]) * 9 + np.sin(f / 5 + ph[1]) * 2, np.cos(f / 15 + ph[2]) * 8]); sway = .04 * np.sin(f / 17 + ph[3])
        grip = None; draw = []
        for k, it in enumerate(items):
            if kind in ("fan", "shuffle"):
                o = ease(t / .45) if kind == "fan" else 1
                wob = 0 if kind == "fan" else np.sin(f / 9 + k * 1.7 + ph[4]) * .16
                a_ = -np.pi / 2 + (k - (count - 1) / 2) * step * (.15 + .85 * o) + wob + sway + off[k, 0] * .02
                R = np.array([[np.cos(a_), -np.sin(a_)], [np.sin(a_), np.cos(a_)]]); piv = np.array([S / 2, 500]) + hand
                p = piv - R @ np.array([-L * .4, L * .04]) + off[k, 2:] * 5; a_ += np.pi * turn[k]
                grip = (piv, np.pi / 2 + .25, L * .11, L * .6, SKIN[n % 6])
            elif kind == "deal":
                u = t * count - k                                             # one slot each: slide in, rest, slide out
                if not 0 <= u <= 1: continue
                x = S / 2 + (1 - ease(u / .25)) * -560 + ease((u - .72) / .25) * 560
                p, a_ = np.array([x, 320]) + hand * .5, off[k, 0] * .2 + np.pi * turn[k]
            else:
                pan = np.array([-(W * .9) * ease(t / .8), 0]) if kind == "sweep" else 0
                p, a_ = it["p"] + pan + hand * .6, it["a"]
            it["M"] = place(it.get("L", L), it["w"], it["h"], *p, a_); draw.append(it)
        im, vis = render(A, bg, draw, light, rng, grip); cv2.imwrite(f"{d}/{f:03d}.jpg", im, [cv2.IMWRITE_JPEG_QUALITY, 88])
    json.dump(dict(kind=kind, items=[i["c"] for i in items], fps=15), open(d + "/truth.json", "w"))

KINDS = ["fan", "shuffle", "spread", "coins", "sweep", "deal"]
A = None
def init(raw):
    global A; polite(); A = pickle.load(open(raw + "/assets.pkl", "rb"))
if __name__ == "__main__":
    raw, out, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
    with Pool(4, init, (raw,)) as p: list(p.imap_unordered(clip, [(raw, out, k, i) for i in range(n) for k in KINDS]))
