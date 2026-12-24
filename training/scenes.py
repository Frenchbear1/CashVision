"""Synthetic cash scenes with exact ground truth.

Each scene is composited back to front from flat scans of real currency, so for every
bill we know its denomination, its four true corners even where they are hidden, and
exactly which pixels remain visible. Nobody could hand-label a fan of bills that well.
"""
import glob, json, os
import cv2, numpy as np

CLASSES = ["1", "5", "10", "20", "50", "100", "penny", "nickel", "dime", "quarter"]
COIN_MM = {"penny": 19.05, "nickel": 21.21, "dime": 17.91, "quarter": 24.26}
BW, BH = 624, 265            # texture size, real ratio 156 x 66.3 mm
PX_MM = BW / 156.0
CT = 200                     # coin texture size


# ---------- assets ----------
def _trim(img):
    """Remove a uniform scanner border around a bill."""
    g = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
    c = np.median(np.concatenate([g[:3].reshape(-1, 3), g[-3:].reshape(-1, 3)]), 0)
    d = np.abs(g - c).sum(2) > 24
    r, q = d.mean(1) > .3, d.mean(0) > .3
    if r.sum() < img.shape[0] * .8 or q.sum() < img.shape[1] * .8:
        return img
    y, x = np.where(r)[0], np.where(q)[0]
    return img[y[0]:y[-1] + 1, x[0]:x[-1] + 1]


def _coin(path):
    im = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    if im is None: return None
    if im.dtype == np.uint16: im = (im >> 8).astype(np.uint8)
    if im.ndim == 2: im = cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)
    h, w = im.shape[:2]
    if not .85 < w / h < 1.18: return None          # both faces in one picture
    if im.shape[2] == 4 and (im[..., 3] < 20).mean() > .05:
        m = im[..., 3] > 127
        im = im[..., :3]
    else:
        im = im[..., :3]
        k = max(4, h // 60)
        cs = np.concatenate([im[:k, :k], im[:k, -k:], im[-k:, :k], im[-k:, -k:]]).reshape(-1, 3).astype(np.float32)
        if cs.std(0).max() > 30: return None        # busy backdrop, circle not reliable
        m = np.abs(im.astype(np.float32) - np.median(cs, 0)).sum(2) > 45
    m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not cs: return None
    c = max(cs, key=cv2.contourArea)
    (x, y), r = cv2.minEnclosingCircle(c)
    if cv2.contourArea(c) < .9 * np.pi * r * r or r < 50: return None
    M = np.float32([[CT / 2 / r, 0, CT / 2 - x * CT / 2 / r], [0, CT / 2 / r, CT / 2 - y * CT / 2 / r]])
    return cv2.warpAffine(im, M, (CT, CT), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)


class Assets:
    def __init__(self, raw):
        cv2.setNumThreads(1)
        meta = {c["file"]: c for c in json.load(open(f"{raw}/credits.json", encoding="utf8"))}
        self.bills = {}
        for d in CLASSES[:6]:
            self.bills[d] = [[cv2.resize(_trim(cv2.imread(f)), (BW, BH), interpolation=cv2.INTER_AREA)
                              for f in sorted(glob.glob(f"{raw}/bills/{d}_{s}/*"))] for s in ("front", "back")]
        self.coins, self.rejected = {}, []
        for c in CLASSES[6:]:
            l = [[], []]                                   # heads, tails
            for f in sorted(glob.glob(f"{raw}/coins/{c}/*")):
                rel = f"coins/{c}/{os.path.basename(f)}"
                if meta.get(rel, {}).get("license") == "Fair use": continue
                t = _coin(f)
                if t is None: self.rejected.append(rel); continue
                name = meta.get(rel, {}).get("title", "").lower()
                l[int(not any(k in name for k in ("obv", "quarter proof", "2002.png")))].append(t)
            self.coins[c] = l
        self.tex = sorted(glob.glob(f"{raw}/backgrounds/t_*.jpg"))
        self.room = sorted(glob.glob(f"{raw}/backgrounds/h_*.jpg"))


# ---------- helpers ----------
def smooth(rng, h, w, k):
    return cv2.resize(rng.standard_normal((k, k)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)


def background(A, rng, S):
    r = rng.random()
    if r < .55:
        im = cv2.imread(A.tex[rng.integers(len(A.tex))])
        h, w = im.shape[:2]; im = im[int(h * .24):int(h * .76), int(w * .24):int(w * .76)]   # previews are drawn on a sphere
        s = rng.uniform(.5, 1.0)
        n = max(32, int(min(im.shape[:2]) * s))
        y, x = rng.integers(im.shape[0] - n + 1), rng.integers(im.shape[1] - n + 1)
        im = np.rot90(im[y:y + n, x:x + n], rng.integers(4))
    elif r < .9:
        im = cv2.imread(A.room[rng.integers(len(A.room))])
        n = int(min(im.shape[:2]) * rng.uniform(.3, 1))
        y, x = rng.integers(im.shape[0] - n + 1), rng.integers(im.shape[1] - n + 1)
        im = im[y:y + n, x:x + n]
        if rng.random() < .5: im = cv2.GaussianBlur(im, (0, 0), rng.uniform(1, 6))
    else:
        im = np.full((S, S, 3), rng.integers(10, 245, 3), np.uint8)
    im = cv2.resize(im, (S, S), interpolation=cv2.INTER_AREA).astype(np.float32)
    if rng.random() < .3:                                  # neutral / dark tables are common
        im = im * .4 + im.mean(2, keepdims=True) * .6
    return np.clip(im * rng.uniform(.5, 1.25), 0, 255)


def distractor(img, rng, S):
    """Paper, cards, receipts and phones: things that look a little like money."""
    for _ in range(rng.integers(1, 5)):
        w, h = rng.uniform(.1, .6) * S, rng.uniform(.06, .4) * S
        q = cv2.boxPoints(((rng.uniform(0, S), rng.uniform(0, S)), (w, h), rng.uniform(0, 180)))
        base = np.array([[225, 230, 230], [200, 225, 205], [30, 30, 32], rng.integers(0, 255, 3)][rng.integers(4)], np.float32)
        tw, th = 300, 160
        t = np.full((th, tw, 3), np.clip(base * rng.uniform(.8, 1.05), 0, 255), np.uint8)
        ink = (rng.integers(0, 110, 3) if base.mean() > 120 else rng.integers(150, 255, 3)).tolist()
        for _ in range(rng.integers(0, 14)):
            s = "".join(rng.choice(list("0123456789ABCDEFGHKLMNRSTU$ "), rng.integers(2, 14)))
            cv2.putText(t, s, (int(rng.integers(0, 220)), int(rng.integers(12, th))), int(rng.integers(0, 5)), rng.uniform(.3, 1.6), ink, int(rng.integers(1, 4)), cv2.LINE_AA)
        if rng.random() < .3: cv2.ellipse(t, (tw // 2, th // 2), (45, 60), 0, 0, 360, ink, 2)
        H = cv2.getPerspectiveTransform(np.float32([[0, 0], [tw, 0], [tw, th], [0, th]]), q.astype(np.float32))
        m = cv2.warpPerspective(np.full((th, tw), 1., np.float32), H, (S, S), flags=cv2.INTER_LINEAR)[..., None]
        img[:] = img * (1 - m) + cv2.warpPerspective(t, H, (S, S)).astype(np.float32) * m


def bill_texture(A, rng, d):
    side = int(rng.random() < .45)
    l = A.bills[d][side]
    # newer designs listed first and seen more often in circulation
    t = l[0 if rng.random() < .55 else rng.integers(len(l))].astype(np.float32)
    g = t.mean(2, keepdims=True)
    t = g + (t - g) * rng.uniform(.5, 1.25)                                  # ink fade
    lo = rng.uniform(0, 45)
    t = lo + t * (rng.uniform(190, 255) - lo) / 255                          # contrast loss
    t *= 1 + smooth(rng, BH, BW, int(rng.integers(3, 14)))[..., None] * rng.uniform(0, .09)   # crumple
    if rng.random() < .4:
        t *= 1 - np.clip(smooth(rng, BH, BW, 6), 0, 2)[..., None] * np.array([.12, .07, .04], np.float32) * rng.random()
    for _ in range(rng.integers(0, 4)):                                       # fold lines
        ramp = np.arange(BW if rng.random() < .7 else BH, dtype=np.float32)
        p = rng.choice([.5, .25, .75, rng.random()]) * len(ramp)
        f = 1 + (np.exp(-((ramp - p) / rng.uniform(1, 4)) ** 2) - .5 * np.exp(-((ramp - p) / 22) ** 2)) * rng.uniform(-.25, .2)
        f *= 1 + np.sign(ramp - p) * rng.uniform(0, .07)
        t *= f[None, :, None] if len(ramp) == BW else f[:, None, None]
    return np.clip(t, 0, 255)


def paste_warp(img, ids, tex, alpha, M, ident, rng, shadow, S):
    """Composite one object and record it in the per-pixel owner map."""
    h, w = tex.shape[:2]
    q = cv2.perspectiveTransform(np.float32([[[0, 0], [w, 0], [w, h], [0, h]]]), M)[0]
    pad = 14
    x0, y0 = np.floor(q.min(0)).astype(int) - pad; x1, y1 = np.ceil(q.max(0)).astype(int) + pad
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(S, x1), min(S, y1)
    if x1 - x0 < 4 or y1 - y0 < 4: return
    T = np.float32([[1, 0, -x0], [0, 1, -y0], [0, 0, 1]]) @ M
    sz = (x1 - x0, y1 - y0)
    scale = max(np.linalg.norm(q[1] - q[0]) / w, .02)
    if scale < .6:                                                            # avoid aliasing on small copies
        f = max(scale * 1.4, .05)
        tex = cv2.resize(tex, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
        alpha = cv2.resize(alpha, (tex.shape[1], tex.shape[0]), interpolation=cv2.INTER_AREA)
        T = T @ np.diag([w / tex.shape[1], h / tex.shape[0], 1]).astype(np.float32)
    t = cv2.warpPerspective(tex, T, sz, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    a = cv2.warpPerspective(alpha, T, sz, flags=cv2.INTER_LINEAR)
    roi = img[y0:y1, x0:x1]
    if shadow:
        dx, dy, bl, st = shadow
        s = cv2.warpAffine(a, np.float32([[1, 0, dx], [0, 1, dy]]), sz)
        roi *= 1 - cv2.GaussianBlur(s, (0, 0), bl)[..., None] * st
    a3 = a[..., None]
    roi[:] = roi * (1 - a3) + t * a3
    ids[y0:y1, x0:x1][a > .5] = ident


def bend(tex, rng, amt):
    """Curl a bill along its length. Returns texture, alpha and its four corners."""
    m = 60
    H, W = BH + 2 * m, BW
    x = np.linspace(-1, 1, W, dtype=np.float32)
    A1, A2, ph = rng.uniform(-1, 1) * amt * m, rng.uniform(-1, 1) * amt * m * .5, rng.uniform(0, 6)
    dy = np.clip(A1 * (x * x - .5) + A2 * np.sin(x * 2.5 + ph), -m + 2, m - 2)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    my = yy - m - dy[None]
    t = cv2.remap(tex.astype(np.float32), xx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    t *= (1 + np.gradient(dy)[None, :, None] * rng.uniform(-2, 2) * .5)
    a = ((my >= 0) & (my <= BH - 1)).astype(np.float32)
    c = np.float32([[0, m + dy[0]], [W, m + dy[-1]], [W, m + dy[-1] + BH], [0, m + dy[0] + BH]])
    return np.clip(t, 0, 255), a, c


def wear(t, a, c, back, rng):
    """Rough handling: wrinkles that move the paper, tears, pen marks, folded corners, folded in half.
    t, a, c: texture, alpha and corners from bend(). Corners stay where the flat bill's corners would be,
    except for a bill folded in half, whose outline really is the half."""
    H, W = a.shape; yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    if rng.random() < .1:                                                     # pen or marker
        for _ in range(rng.integers(1, 4)):
            q = np.cumsum(np.vstack([[rng.uniform(.1, .9) * W, rng.uniform(.3, .7) * H], rng.normal(0, 16, (int(rng.integers(4, 14)), 2))]), 0)
            u = np.clip(t, 0, 255).astype(np.uint8); cv2.polylines(u, [np.int32(q)], False, [(120, 40, 20), (30, 30, 30), (40, 40, 190)][rng.integers(3)], int(rng.integers(1, 5)), cv2.LINE_AA); t = u.astype(np.float32)
    if rng.random() < .5:                                                     # creased sheet: sharp ridges between flat facets
        k = int(rng.integers(4, 13)); h = -np.abs(smooth(rng, H, W, k)) - .5 * np.abs(smooth(rng, H, W, k * 2)); amt = .15 + .85 * rng.random() ** 2      # mostly mild, now and then badly crumpled
        gy, gx = np.gradient(cv2.GaussianBlur(h, (0, 0), 1.6)); th = rng.uniform(0, 6.28)
        t = t * (1 + .3 * np.tanh((gx * np.cos(th) + gy * np.sin(th)) * W / k * .3 * amt))[..., None]
        dx, dy = smooth(rng, H, W, k) * 5 * amt, smooth(rng, H, W, k) * 5 * amt
        t = cv2.remap(t, xx + dx, yy + dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE); a = cv2.remap(a, xx + dx, yy + dy, cv2.INTER_LINEAR)
    for _ in range(int(rng.integers(1, 3)) if rng.random() < .1 else 0):      # tear or nick from a long edge
        x, top, d, w = rng.uniform(.05, .95) * W, rng.random() < .5, rng.uniform(.05, .35) * BH, rng.uniform(2, 14)
        e = float(c[0, 1] if top else c[3, 1]); sg = 1 if top else -1
        q = np.array([[x - w, e - sg * 70], [x - w, e], [x + rng.uniform(-9, 9), e + sg * d], [x + w, e], [x + w, e - sg * 70]])
        m = np.zeros((H, W), np.uint8); cv2.fillPoly(m, [np.int32(q)], 255, cv2.LINE_AA); a = a * (1 - m / np.float32(255))
    if rng.random() < .06:                                                    # folded in half
        x = W * rng.uniform(.42, .58); keep = xx < x; right = rng.random() < .5
        a = a * (~keep if right else keep); g = np.exp(-np.abs(xx - x) / 9)[..., None]; t = t * (1 - g * rng.uniform(0, .4)); c = c.copy(); i, j = ([0, 3], [1, 2]) if right else ([1, 2], [0, 3])
        c[i] = c[i] + (c[j] - c[i]) * abs((x - c[i[0], 0]) / W)
        return np.clip(t, 0, 255), a, c
    for i in range(4):                                                        # folded corners
        if rng.random() > .09: continue
        u, v = c[(i + 1) % 4] - c[i], c[(i + 3) % 4] - c[i]; big = rng.uniform(.08, .45) * BH
        P, Q = c[i] + u / np.linalg.norm(u) * big * rng.uniform(.6, 1.5), c[i] + v / np.linalg.norm(v) * min(big, BH * .6) * rng.uniform(.6, 1.2)
        n = np.array([Q[1] - P[1], P[0] - Q[0]], np.float32); n /= np.linalg.norm(n) + 1e-6
        if (c[i] - P) @ n < 0: n = -n
        d = (xx - P[0]) * n[0] + (yy - P[1]) * n[1]; mx, my = xx - 2 * d * n[0], yy - 2 * d * n[1]
        flap = np.where(d < 0, cv2.remap(a, mx, my, cv2.INTER_LINEAR), 0); a = a * np.clip(.5 - d, 0, 1)
        if rng.random() < .65:                                                # towards the camera: the other side shows
            f = cv2.remap(back.astype(np.float32), W - 1 - mx, my - (H - BH) / 2, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE) * rng.uniform(.75, 1.12)
            f *= (1 - .3 * np.exp(d / 5) * (d < 0))[..., None]; sh = cv2.GaussianBlur(flap, (0, 0), 4)[..., None]
            t = t * (1 - .4 * sh) * (1 - flap[..., None]) + f * flap[..., None]
    return np.clip(t, 0, 255), a, c


def coin_texture(A, rng, c):
    l = [x for x in A.coins[c] if x][int(rng.random() < .5) if all(A.coins[c]) else 0]
    t = l[rng.integers(len(l))].astype(np.float32)
    g = cv2.cvtColor(t.astype(np.uint8), cv2.COLOR_BGR2GRAY).astype(np.float32)
    lo, hi = np.percentile(g, [4, 96]); g = np.clip((g - lo) / max(hi - lo, 20), 0, 1)
    if rng.random() < .35: g = 1 - g                                         # light from the other side / proof fields
    g = g * rng.uniform(.25, .8) + rng.uniform(.1, .3)
    yy, xx = np.mgrid[-1:1:CT * 1j, -1:1:CT * 1j].astype(np.float32)
    th = rng.uniform(0, 6.28)
    g = g * (1 + (xx * np.cos(th) + yy * np.sin(th)) * rng.uniform(0, .4))
    rr = np.sqrt(xx * xx + yy * yy)
    if rng.random() < .5:                                                     # radial metal glare
        g += np.clip(np.cos(2 * (np.arctan2(yy, xx) - rng.uniform(0, 6))), 0, 1) ** 3 * rng.uniform(0, .35) * (rr > .15)
    g += np.exp(-((rr - .95) / .035) ** 2) * rng.uniform(-.25, .35)          # rim
    if c == "penny":
        col = np.array([[45, 95, 190], [40, 70, 130], [70, 125, 215], [35, 50, 80], [75, 105, 150]][rng.integers(5)], np.float32) * rng.uniform(.8, 1.3)
    else:
        v = rng.uniform(150, 235); col = np.array([v * rng.uniform(.85, 1.02), v, v * rng.uniform(.98, 1.1)], np.float32)
    out = g[..., None] * col * 1.25
    if rng.random() < .3: out = out * .5 + t * .5 * rng.uniform(.7, 1.1)
    out *= 1 + smooth(rng, CT, CT, 7)[..., None] * rng.uniform(0, .12)
    return np.clip(out, 0, 255), np.clip((1 - rr) * CT / 3, 0, 1)


def finger(img, ids, rng, S, p, ang, width, length, tone, nail=True):
    """A soft-shaded capsule in a skin tone, drawn over the cash."""
    n = 14
    d = np.array([np.cos(ang), np.sin(ang)]); nrm = np.array([-d[1], d[0]])
    cur = rng.uniform(-.25, .25)
    pts = [np.array(p) + d * length * k / n + nrm * cur * length * (k / n) ** 2 for k in range(n + 1)]
    m = np.zeros((S, S), np.uint8)
    for k in range(n): cv2.line(m, tuple(np.int32(pts[k])), tuple(np.int32(pts[k + 1])), 255, max(3, int(width * (1 + .25 * k / n))), cv2.LINE_AA)
    ys, xs = np.where(m)
    if not len(ys): return
    y0, y1, x0, x1 = max(0, ys.min() - 12), min(S, ys.max() + 13), max(0, xs.min() - 12), min(S, xs.max() + 13)
    mm = m[y0:y1, x0:x1]
    dt = cv2.distanceTransform((mm > 127).astype(np.uint8), cv2.DIST_L2, 3)
    sh = .62 + .42 * np.sqrt(np.clip(dt / (width * .5), 0, 1))
    roi = img[y0:y1, x0:x1]
    roi *= 1 - cv2.GaussianBlur(mm.astype(np.float32) / 255, (0, 0), 5)[..., None] * .35
    a = (mm.astype(np.float32) / 255)[..., None]
    roi[:] = roi * (1 - a) + (tone * (sh * (1 + smooth(rng, *mm.shape, 5) * .04))[..., None]) * a
    if nail and rng.random() < .6:                                            # nail
        c = np.array(p) + d * width * .15
        nm = np.zeros((S, S), np.uint8)
        cv2.ellipse(nm, tuple(int(v) for v in c), (max(1, int(width * .42)), max(1, int(width * .3))), float(np.degrees(ang)), 0, 360, 255, -1, cv2.LINE_AA)
        a = (nm[y0:y1, x0:x1].astype(np.float32) / 255 * .8)[..., None]
        roi[:] = roi * (1 - a) + np.clip(tone * [1.2, 1.15, 1.08] * rng.uniform(.85, 1.1), 0, 255).astype(np.float32) * a
    ids[y0:y1, x0:x1][mm > 127] = 0


SKIN = np.float32([[150, 180, 225], [120, 155, 210], [95, 130, 190], [70, 100, 155], [50, 70, 110], [35, 48, 75]])


# ---------- layouts ----------
def bill_layout(rng, S):
    """Centre, angle and scale for each bill, back to front."""
    kind = rng.choice(["spread", "fan", "stairs", "pile", "hands", "heap", "deck", "close"], p=[.15, .23, .11, .08, .07, .13, .1, .13])
    out, grips = [], []
    if kind == "spread":
        n = int(rng.integers(1, 14)); L = S * rng.uniform(.22, .9 if n < 4 else .5)
        for _ in range(n): out.append((rng.uniform(.05, .95) * S, rng.uniform(.05, .95) * S, rng.uniform(0, 2 * np.pi), L * rng.uniform(.93, 1.07)))
    elif kind == "close":                                   # the camera right above a few bills
        n = int(rng.integers(1, 6)); L = S * rng.uniform(.65, 1.3); t = rng.uniform(0, 2 * np.pi); loose = rng.choice([.06, .5, 3.])
        for _ in range(n): out.append((*(rng.uniform(.38, .62, 2) if n == 1 else rng.uniform(.12, .88, 2)) * S, t + rng.normal(0, loose), L * rng.uniform(.96, 1.04)))
    elif kind == "pile":
        n = int(rng.integers(3, 14)); L = S * rng.uniform(.3, .65); c = rng.uniform(.35, .65, 2) * S; sp = rng.uniform(.12, .32) * S
        for _ in range(n): out.append((c[0] + rng.normal() * sp, c[1] + rng.normal() * sp, rng.uniform(0, 2 * np.pi), L))
    elif kind == "heap":                                    # a whole wad emptied onto a table
        n = int(rng.integers(14, 41)); L = S * rng.uniform(.17, .36); w = rng.uniform(.13, .24) * S; h = w * rng.uniform(.25, .8); lean = rng.uniform(0, 2 * np.pi); loose = rng.uniform(.3, 1.6)
        t = rng.uniform(0, np.pi); c = rng.uniform(.42, .58, 2) * S
        for _ in range(n):
            u, v = np.clip(rng.normal(), -2, 2) * w, rng.normal() * h
            out.append((c[0] + u * np.cos(t) - v * np.sin(t), c[1] + u * np.sin(t) + v * np.cos(t), lean + rng.normal(0, loose) + (np.pi if rng.random() < .4 else 0), L * rng.uniform(.97, 1.03)))
    elif kind == "deck":                                    # thumbing a stack out of one hand onto a pile
        L = S * rng.uniform(.38, .7); a = -np.pi / 2 + rng.normal(0, .3); c = np.array([rng.uniform(.18, .45), rng.uniform(.45, .65)]) * S; sgn = 1 if rng.random() < .7 else -1
        if sgn < 0: c[0] = S - c[0]
        for _ in range(int(rng.integers(0, 16))): out.append((c[0] + sgn * rng.uniform(.3, .75) * L, c[1] + rng.normal(.1, .16) * L, a + sgn * rng.normal(.35, .4) + (np.pi if rng.random() < .3 else 0), L * rng.uniform(.95, 1)))
        x = -.16 * L
        for _ in range(int(rng.integers(5, 22))): out.append((c[0] + sgn * x, c[1] + rng.normal(0, .008) * L, a + rng.normal(0, .012) + (np.pi if rng.random() < .3 else 0), L)); x += L * rng.uniform(.002, .03)
        for k in range(int(rng.integers(2, 6))): x += L * rng.uniform(.06, .2); out.append((c[0] + sgn * x, c[1] + rng.normal(0, .02) * L, a + sgn * .09 * (k + 1) + rng.normal(0, .04) + (np.pi if rng.random() < .3 else 0), L))
        grips.append((c + np.array([-sgn * .1, .3]) * L, a + sgn * .7, L))
    elif kind == "stairs":
        n = int(rng.integers(2, 11)); L = S * rng.uniform(.35, .85); a = rng.uniform(0, 2 * np.pi)
        along = rng.random() < .5; step = L * (rng.uniform(.05, .22) if along else rng.uniform(.05, .3))
        d = np.array([np.cos(a), np.sin(a)]) if along else np.array([-np.sin(a), np.cos(a)])
        c = rng.uniform(.4, .6, 2) * S - d * step * (n - 1) / 2
        for k in range(n):
            j = rng.normal(0, .02 * L, 2); out.append((*(c + d * step * k + j), a + rng.normal(0, .06) + (np.pi if rng.random() < .25 else 0), L))
    else:
        for h in range(2 if kind == "hands" else 1):
            n = int(rng.integers(2, 12 if kind == "fan" else 7)); L = S * (rng.uniform(.4, .95) if kind == "fan" else rng.uniform(.3, .55))
            piv = np.array([rng.uniform(.3, .7), rng.uniform(.6, .95)]) * S if kind == "fan" else np.array([.25 + .5 * h, rng.uniform(.6, .85)]) * S
            mid = -np.pi / 2 + rng.normal(0, .35)
            if kind == "fan" and rng.random() < .3: n = int(rng.integers(10, 38))   # a full hand
            step = min(rng.uniform(.07, .32), rng.uniform(1.8, 3.6) / n); sgn = rng.choice([-1, 1])
            # hold point: near one short end, usually towards a corner
            hx, hy = -L * rng.uniform(.28, .48), L * BH / BW * rng.uniform(-.35, .35)
            for k in range(n):
                a = mid + sgn * (k - (n - 1) / 2) * step + rng.normal(0, .025)
                R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
                c = piv - R @ np.array([hx, hy]) + rng.normal(0, .012 * L, 2)
                out.append((*c, a + (np.pi if rng.random() < .3 else 0), L))
            grips.append((piv, mid, L))
    return kind, out, grips


def make_scene(A, rng, S=512):
    img = background(A, rng, S)
    ids = np.zeros((S, S), np.int16)
    objs = []
    mode = rng.choice(["bills", "coins", "both", "none"], p=[.69, .2, .07, .04])
    if rng.random() < .3 or mode == "none": distractor(img, rng, S)
    c = S / 2
    tilt = np.eye(3, dtype=np.float32)
    if rng.random() < .75:
        k = rng.uniform(0, .00075, 2) * rng.choice([-1, 1], 2)
        tilt = np.float32([[1, 0, c], [0, 1, c], [0, 0, 1]]) @ np.float32([[1, 0, 0], [0, 1, 0], [k[0], k[1], 1]]) @ np.float32([[1, 0, -c], [0, 1, -c], [0, 0, 1]])
    la = rng.uniform(0, 2 * np.pi); hard = rng.uniform(.15, .55)
    kind = "none"; grips = []; Lref = None
    if mode in ("bills", "both"):
        kind, lay, grips = bill_layout(rng, S)
        if mode == "both": lay, grips = lay[:5], []
        same = rng.random() < .25; d0 = CLASSES[rng.integers(6)]
        sd = rng.uniform(1, 5)
        for (x, y, a, L) in lay:
            Lref = L
            d = d0 if same else CLASSES[rng.integers(6)]
            t, al, cor = bend(bill_texture(A, rng, d), rng, rng.uniform(0, .75) if kind in ("fan", "hands") else rng.uniform(0, .25))
            if rng.random() < .6: t, al, cor = wear(t, al, cor, A.bills[d][int(rng.random() < .5)][0], rng)
            if rng.random() < (.12 if kind in ("deck", "heap") else .02):      # caught in mid-air
                k = int(rng.integers(8, 44)); K = cv2.warpAffine(np.diag(np.zeros(k, np.float32)) + (np.arange(k)[:, None] == k // 2).astype(np.float32), cv2.getRotationMatrix2D((k / 2 - .5, k / 2 - .5), rng.uniform(0, 180), 1), (k, k)); K /= K.sum()
                al = cv2.filter2D(np.float32(al), -1, K); t = cv2.filter2D(np.float32(t), -1, K)
            s = L / BW
            R = np.float32([[np.cos(a) * s, -np.sin(a) * s, x], [np.sin(a) * s, np.cos(a) * s, y], [0, 0, 1]]) @ np.float32([[1, 0, -BW / 2], [0, 1, -t.shape[0] / 2], [0, 0, 1]])
            j = np.eye(3, dtype=np.float32); j[2, :2] = rng.normal(0, .00012, 2)
            M = (tilt @ R @ j).astype(np.float32)
            objs.append([CLASSES.index(d), cv2.perspectiveTransform(cor[None], M)[0]])
            t = t * rng.uniform(.88, 1.08)
            paste_warp(img, ids, t, al, M, len(objs), rng, (np.cos(la) * sd, np.sin(la) * sd, rng.uniform(1.5, 5), hard), S)
        tone = SKIN[rng.integers(6)] * rng.uniform(.85, 1.1)
        for piv, mid, L in grips:
            if rng.random() < .85:
                w = L * rng.uniform(.085, .13)
                for _ in range(rng.integers(1, 3)): finger(img, ids, rng, S, piv + rng.normal(0, .05 * L, 2), mid + np.pi + rng.normal(0, .5), w, L * .6, tone)
            if rng.random() < .5:                                             # palm, wrist and sleeve
                w = L * rng.uniform(.26, .42); back = mid + np.pi + rng.normal(0, .5); q = piv + np.array([np.cos(back), np.sin(back)]) * L * rng.uniform(.2, .4)
                finger(img, ids, rng, S, q, back, w, L * rng.uniform(.7, 1.4), tone, nail=False)
                if rng.random() < .5: finger(img, ids, rng, S, q + np.array([np.cos(back), np.sin(back)]) * L * .4, back, w * 1.25, L * 1.4, rng.uniform(20, 200) * rng.uniform(.7, 1.2, 3), nail=False)
        if kind in ("heap", "deck") and rng.random() < .3:                    # the other hand moving things about
            q, back = rng.uniform(.25, .75, 2) * S, np.pi / 2 + rng.normal(0, .5)
            for k in range(4): finger(img, ids, rng, S, q + np.array([(k - 1.5) * .06, abs(k - 1.3) * .03]) * S, back + (1.5 - k) * .12, S * .05, S * .24, tone)
            finger(img, ids, rng, S, q + np.array([0, .24]) * S, back, S * .22, S * .5, tone, nail=False)
        if not grips and rng.random() < .2:
            for _ in range(rng.integers(1, 5)): finger(img, ids, rng, S, rng.uniform(.1, .9, 2) * S, rng.uniform(0, 6.28), S * rng.uniform(.05, .1), S * .5, tone)
    if mode in ("coins", "both"):
        if mode == "both": mm = Lref / 156
        else:
            n0 = rng.random()
            mm = S * (rng.uniform(.045, .14) if n0 < .45 else rng.uniform(.13, .4)) / 24.26 * (1 if n0 < .45 else .7)
        r = mm * 11
        n = int(np.clip(rng.uniform(.03, .5) * S * S / (4 * r * r), 1, 90 if mode == "coins" else 12))
        pile = rng.random() < .22; placed = []
        mix = rng.dirichlet(np.ones(4) * 1.2)
        for _ in range(n):
            cn = CLASSES[6 + rng.choice(4, p=mix)]; rad = COIN_MM[cn] * mm / 2
            for _try in range(12):
                p = (S / 2 + rng.normal(0, S * .16, 2)) if pile else rng.uniform(-.02, 1.02, 2) * S
                if pile and rng.random() < .5 or all((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 > (rad + q[2]) ** 2 for q in placed): break
            else: continue
            placed.append((*p, rad))
            t, al = coin_texture(A, rng, cn); s = 2 * rad / CT; a = rng.uniform(0, 6.28)
            R = np.float32([[np.cos(a) * s, -np.sin(a) * s, p[0]], [np.sin(a) * s, np.cos(a) * s, p[1]], [0, 0, 1]]) @ np.float32([[1, 0, -CT / 2], [0, 1, -CT / 2], [0, 0, 1]])
            M = (tilt @ R).astype(np.float32)
            th = np.linspace(0, 2 * np.pi, 24, endpoint=False)
            e = cv2.perspectiveTransform(np.float32([np.stack([CT / 2 + CT / 2 * np.cos(th), CT / 2 + CT / 2 * np.sin(th)], 1)]), M)[0]
            (x0, y0), (x1, y1) = e.min(0), e.max(0)
            objs.append([CLASSES.index(cn), np.float32([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])])
            sd = max(1, rad * .12)
            paste_warp(img, ids, t, al, M, len(objs), rng, (np.cos(la) * sd, np.sin(la) * sd, max(.8, rad * .1), hard + .1), S)
    # camera
    yy, xx = np.mgrid[-1:1:S * 1j, -1:1:S * 1j].astype(np.float32)
    th = rng.uniform(0, 6.28)
    img *= (1 + (xx * np.cos(th) + yy * np.sin(th)) * rng.uniform(0, .4))[..., None]
    if rng.random() < .3: img *= (1 - np.clip(smooth(rng, S, S, 4), 0, 1.2) * rng.uniform(.1, .45))[..., None]
    if rng.random() < .25:
        g = np.exp(-((xx - rng.uniform(-1, 1)) ** 2 + (yy - rng.uniform(-1, 1)) ** 2) / rng.uniform(.02, .2)); img += g[..., None] * rng.uniform(20, 130)
    img *= np.array([rng.uniform(.6, 1.15), 1, rng.uniform(.88, 1.2)], np.float32) * rng.uniform(.6, 1.45)
    if rng.random() < .3: img = cv2.GaussianBlur(img, (0, 0), rng.uniform(.4, 1.5))
    if rng.random() < .15:
        k = int(rng.integers(3, 10)); K = np.zeros((k, k), np.float32); K[k // 2] = 1
        K = cv2.warpAffine(K, cv2.getRotationMatrix2D((k / 2 - .5, k / 2 - .5), rng.uniform(0, 180), 1), (k, k)); img = cv2.filter2D(img, -1, K / max(K.sum(), .1))
    img += rng.standard_normal((S, S, 1)).astype(np.float32) * rng.uniform(0, 9)
    img = np.clip(img, 0, 255).astype(np.uint8)
    return img, *label(ids, objs, S), kind if mode == "bills" else mode


def label(ids, objs, S):
    """Rows: class, anchor x, y, visible fraction, 8 corner coords, ignore flag.

    The anchor is the most interior *visible* point, so bills stacked almost on top of
    each other still get well separated anchors. That is what makes a fan countable.

    Also returns a map of where each bill is most open to view (row number + 1). On a large bill or
    a long strip many places are equally interior, so training accepts any of them as the anchor.
    """
    rows = []; core = np.zeros((S, S), np.uint8)
    for i, (c, q) in enumerate(objs):
        full = abs(cv2.contourArea(q.astype(np.float32)))
        if c >= 6: full *= np.pi / 4
        m = (ids == i + 1)
        vis = int(m.sum())
        if vis < 12: continue
        ys, xs = np.where(m); y0, x0 = ys.min(), xs.min()
        sub = np.pad(m[y0:ys.max() + 1, x0:xs.max() + 1].astype(np.uint8), 1)
        dt = cv2.distanceTransform(sub, cv2.DIST_L2, 3); r = dt.max()
        # pull towards the centroid of the deep region: stable when the maximum is a ridge
        yy, xx = np.where(dt > r * .8); cy, cx = yy.mean(), xx.mean()
        k = np.argmin((yy - cy) ** 2 + (xx - cx) ** 2)
        f = min(1., vis / max(full, 1))
        side = min(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[1]))
        ign = r < 2.5 or (f < .05 if c < 6 else f < .35) or r < side * .035
        rows.append([c, xx[k] + x0 - 1, yy[k] + y0 - 1, f, *q.reshape(-1), float(ign)])
        if c < 6 and len(rows) < 256: yy, xx = np.where(dt > r * .72); core[yy + y0 - 1, xx + x0 - 1] = len(rows)
    return np.array(rows, np.float32).reshape(-1, 13), core
