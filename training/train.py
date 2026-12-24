"""usage: python train.py <data-dir> <out-dir> --minutes 90 [--batch 16] [--init ckpt] [--lr 1.5e-3]
Training length is wall-clock based, so it fits whatever machine you have. New scenes that the
generator adds to <data-dir> while training runs are picked up automatically."""
import argparse, copy, glob, json, os, queue, threading, time
import cv2, numpy as np, torch, torch.nn.functional as F
from model import CashNet
from decode import decode
import metrics
cv2.setNumThreads(1)
SRC, S, ST = 512, 416, 8          # generated size, training crop, output stride
G = S // ST

def augment(im, lab, core, rng):
    lab = np.concatenate([lab, np.arange(1, len(lab) + 1, dtype=np.float32)[:, None]], 1)      # last column: number in the core map
    a = rng.integers(4) * np.pi / 2 + (rng.normal(0, .1) if rng.random() < .4 else 0)
    k = np.exp(rng.uniform(np.log(.68), np.log(1.3)))
    c = SRC / 2 - .5; o = S / 2 - .5; ca, sa = np.cos(a) * k, np.sin(a) * k; j = abs(SRC * k - S) / 2 + 12; t = rng.uniform(-j, j, 2)
    M = np.float32([[ca, -sa, o - ca * c + sa * c + t[0]], [sa, ca, o - sa * c - ca * c + t[1]]])
    core = cv2.warpAffine(core, M, (S, S), flags=cv2.INTER_NEAREST)[ST // 2::ST, ST // 2::ST]      # one value per output cell
    im = cv2.warpAffine(im, M, (S, S), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=tuple(int(v) for v in rng.integers(0, 255, 3)))
    if len(lab):
        f = lambda p: p @ M[:, :2].T + M[:, 2]
        lab[:, 1:3] = f(lab[:, 1:3]); q = f(lab[:, 4:12].reshape(-1, 2)).reshape(-1, 4, 2)
        co = lab[:, 0] >= 6                       # coin boxes stay axis aligned
        if co.any():
            qc = q[co]; ctr = qc.mean(1); half = np.linalg.norm(qc[:, 1] - qc[:, 0], axis=1) / 2, np.linalg.norm(qc[:, 3] - qc[:, 0], axis=1) / 2
            w, h = (half[1], half[0]) if abs(np.sin(a)) > .7 else half
            sg = np.float32([[-1, -1], [1, -1], [1, 1], [-1, 1]]); q[co] = ctr[:, None] + sg[None] * np.stack([w, h], 1)[:, None]
        lab[:, 4:12] = q.reshape(-1, 8)
        lab = lab[(lab[:, 1] > 1) & (lab[:, 1] < S - 2) & (lab[:, 2] > 1) & (lab[:, 2] < S - 2) | np.isin(lab[:, 13], core)]
    x = im.astype(np.float32) / 255
    if rng.random() < .8: x = np.clip(x, 0, 1) ** rng.uniform(.65, 1.5) * rng.uniform(.7, 1.25, 3).astype(np.float32) ** .6
    if rng.random() < .2: x = x + (x.mean(2, keepdims=True) - x) * rng.uniform(.2, 1)
    if rng.random() < .15: n = int(S * rng.uniform(.4, .8)); x = cv2.resize(cv2.resize(x, (n, n), interpolation=cv2.INTER_AREA), (S, S))
    return (np.clip(x, 0, 1) * 255).astype(np.uint8), lab, core

def targets(lab, core):
    """any_: cells where a bill may be found, numbered by bill. The loss picks one of them per bill."""
    any_ = np.zeros((G, G), np.int64)
    hm = np.zeros((G, G), np.float32); w = np.ones((G, G), np.float32); own = np.zeros((G, G), np.float32)
    cl = np.zeros((G, G), np.int64); q = np.zeros((8, G, G), np.float32); v = np.zeros((G, G), np.float32); sz = np.ones((G, G), np.float32); bill = np.zeros((G, G), np.float32)
    for r in lab:
        cells = core == int(r[13]) if r[0] < 6 else np.zeros((G, G), bool); n = int(cells.sum())
        c = int(r[0]); Q = r[4:12].reshape(4, 2); side = min(np.linalg.norm(Q[1] - Q[0]), np.linalg.norm(Q[2] - Q[1]))
        if n:
            if r[12]: w[cells] = 0; continue
            any_[cells] = int(r[13]); own[cells] = max(.15, min(1, 4 / n)); cl[cells] = c; v[cells] = r[3]; bill[cells] = 1; sz[cells] = max(np.linalg.norm(Q[1] - Q[0]), 8)
            yy, xx = np.where(cells)
            for k in range(4): q[2 * k, yy, xx] = (Q[k, 0] - xx * ST - 3.5) / 64; q[2 * k + 1, yy, xx] = (Q[k, 1] - yy * ST - 3.5) / 64
            continue
        gx, gy = (r[1] - 3.5) / ST, (r[2] - 3.5) / ST; ix, iy = int(round(gx)), int(round(gy))
        if not (0 <= ix < G and 0 <= iy < G): continue
        sg = np.clip(side * (r[3] if c < 6 else 1) / 2 / ST / 3.2, .6, 1.6); R = int(np.ceil(sg * 3))
        x0, x1, y0, y1 = max(0, ix - R), min(G, ix + R + 1), max(0, iy - R), min(G, iy + R + 1)
        yy, xx = np.mgrid[y0:y1, x0:x1]; g = np.exp(-((xx - ix) ** 2 + (yy - iy) ** 2) / (2 * sg * sg)).astype(np.float32)
        if r[12]: w[y0:y1, x0:x1] = np.minimum(w[y0:y1, x0:x1], 1 - (g > .1)); continue
        hm[y0:y1, x0:x1] = np.maximum(hm[y0:y1, x0:x1], g)
        s = (slice(y0, y1), slice(x0, x1)); m = (g > .4) & (g > own[s]) & (any_[s] == 0)
        own[s][m] = g[m]; cl[s][m] = c; v[s][m] = r[3]; bill[s][m] = c < 6; sz[s][m] = max(np.linalg.norm(Q[1] - Q[0]), 8)
        for k in range(4): q[(2 * k, *s)][m] = (Q[k, 0] - xx[m] * ST - 3.5) / 64; q[(2 * k + 1, *s)][m] = (Q[k, 1] - yy[m] * ST - 3.5) / 64
        w[iy, ix] = 1
    return hm, w, own, cl, q, v, sz, bill, any_

def loader(data, bs, stop, seed, workers):
    out = queue.Queue(8); lock = threading.Lock(); st = dict(files=[], t=0, n=seed)
    def pick():
        with lock:
            if time.time() - st["t"] > 60: st["files"] = [f[:-4] for f in glob.glob(data + "/*.npy")]; st["t"] = time.time()
            st["n"] += 1; return st["files"], st["n"]
    def work():
        while not stop.is_set():
            fs, n = pick(); rng = np.random.default_rng([7, n]); X, T = [], []
            while len(X) < bs:
                f = fs[rng.integers(len(fs))]
                try: im, l, c = cv2.imread(f + ".jpg"), np.load(f + ".npy"), cv2.imread(f + ".png", 0)
                except Exception: continue
                if im is None or c is None: continue
                im, l, c = augment(im, l, c, rng); X.append(im[..., ::-1].transpose(2, 0, 1)); T.append(targets(l, c))
            b = [torch.from_numpy(np.stack(X))] + [torch.from_numpy(np.stack(t)) for t in zip(*T)]
            while not stop.is_set():
                try: out.put(b, timeout=1); break
                except queue.Full: pass
    for _ in range(workers): threading.Thread(target=work, daemon=True).start()
    return out

def loss_fn(o, b):
    hm, w, own, cl, q, v, sz, bill, any_ = b
    o = o.float(); s = o[:, 0]; p = torch.sigmoid(s).clamp(1e-5, 1 - 1e-5)
    with torch.no_grad():          # each bill's anchor is wherever on its open part the network is already keenest
        key = any_ + 256 * torch.arange(len(s), device=s.device)[:, None, None]
        top = torch.full((256 * len(s),), -1e9, device=s.device).scatter_reduce(0, key.flatten(), s.flatten(), "amax")
        pick = ((any_ > 0) & (s == top[key])).float()
        w = torch.where((any_ > 0) | (F.max_pool2d(pick[:, None], 3, 1, 1)[:, 0] > 0), w.clamp(max=.3), w)
        own = own + pick; pos = torch.maximum((hm > .999).float(), pick)
    n = pos.sum().clamp(min=1)
    lo = -(pos * (1 - p) ** 2 * torch.log(p) + (1 - pos) * w * (1 - hm) ** 4 * p ** 2 * torch.log(1 - p)).sum() / n
    N = own.sum().clamp(min=1)
    lc = (F.cross_entropy(o[:, 1:11], cl, reduction="none") * own).sum() / N
    d = lambda t: (torch.sqrt((o[:, 11:19] - t) ** 2 + 1e-5).mean(1) * 64 / sz)
    e = d(q); e = torch.where(bill > 0, torch.minimum(e, d(torch.roll(q, 4, 1))), e)
    lr = (e * own).sum() / N
    lv = (F.binary_cross_entropy_with_logits(o[:, 19], v, reduction="none") * own).sum() / N
    return lo + lc + 8 * lr + .2 * lv, (lo.item(), lc.item(), lr.item())

@torch.no_grad()
def evaluate(net, data, dev, n, thr=.35):
    net.eval(); ms = {k: metrics.new() for k in ("all", "bills", "coins")}
    fs = sorted(f[:-4] for f in glob.glob(data + "/*.npy"))[:n]
    for i in range(0, len(fs) // 8 * 8, 8):
        x = np.stack([cv2.imread(f + ".jpg")[..., ::-1].transpose(2, 0, 1) for f in fs[i:i + 8]])
        o = net(torch.from_numpy(x).to(dev).float() / 255).float().cpu().numpy()
        for f, y in zip(fs[i:i + 8], o):
            g = np.load(f + ".npy"); d = decode(y, thr); k = "coins" if len(g) and (g[:, 0] >= 6).mean() > .5 else "bills"
            for a in ("all", k): metrics.update(ms[a], d, g)
    net.train(); return {k: metrics.report(m) for k, m in ms.items()}

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("data"); ap.add_argument("out"); ap.add_argument("--minutes", type=float, default=60)
    ap.add_argument("--batch", type=int, default=16); ap.add_argument("--init"); ap.add_argument("--lr", type=float, default=1.5e-3); ap.add_argument("--val"); ap.add_argument("--seed", type=int, default=0); ap.add_argument("--loaders", type=int, default=4)
    a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
    dev = "xpu" if torch.xpu.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
    net = CashNet(pretrained=not a.init).to(dev, memory_format=torch.channels_last)
    amp = dev != "cpu"
    if a.init: net.load_state_dict(torch.load(a.init, map_location=dev))
    ema = copy.deepcopy(net).eval()
    bb = [p for n, p in net.named_parameters() if n.startswith("b.")]; hd = [p for n, p in net.named_parameters() if not n.startswith("b.")]
    opt = torch.optim.AdamW([dict(params=bb, k=.4), dict(params=hd, k=1.)], lr=a.lr, weight_decay=.02)
    stop = threading.Event(); Q = loader(a.data, a.batch, stop, a.seed * 10**7, a.loaders); t0 = time.time(); T = a.minutes * 60; step = 0; hist = []; last = t0; run = np.zeros(3)
    print(dev, sum(p.numel() for p in net.parameters()) / 1e6, "M params", flush=True)
    while (el := time.time() - t0) < T:
        f = el / T; lr = a.lr * min(1, step / 300 + .02) * (.5 + .5 * np.cos(np.pi * f)) + 1e-6
        for g in opt.param_groups: g["lr"] = lr * g["k"]
        b = [x.to(dev, non_blocking=True) for x in Q.get()]
        with torch.autocast(dev, dtype=torch.bfloat16, enabled=amp): o = net((b[0].float() / 255).contiguous(memory_format=torch.channels_last))
        L, parts = loss_fn(o, b[1:]); opt.zero_grad(set_to_none=True); L.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 10.); opt.step(); step += 1; run += parts
        with torch.no_grad():
            m = min(.9985, (1 + step) / (10 + step))
            for (k, e), v in zip(ema.state_dict().items(), net.state_dict().values()): e.lerp_(v, 1 - m) if e.dtype.is_floating_point else e.copy_(v)
        if step % 100 == 0:
            print(f"{el / 60:.1f}m step {step} {100 * a.batch / (time.time() - last):.0f} img/s obj {run[0] / 100:.3f} cls {run[1] / 100:.3f} reg {run[2] / 100:.4f}", flush=True); last = time.time(); run[:] = 0
        if step % 1500 == 0 and a.val:
            r = evaluate(ema, a.val, dev, 160); torch.save(ema.state_dict(), a.out + "/ema.pt"); hist.append(dict(step=step, **r)); json.dump(hist, open(a.out + "/hist.json", "w"))
            print("VAL", json.dumps({k: {x: round(y, 3) for x, y in v.items()} for k, v in r.items()}), flush=True); last = time.time()
    stop.set(); torch.save(ema.state_dict(), a.out + "/ema.pt")
    if a.val: print("FINAL", json.dumps(evaluate(ema, a.val, dev, 1000)), flush=True)
