"""Hand-counted real photographs. usage: python eval_real.py <model.onnx> <photo-dir> [overlay-dir]"""
import glob, json, os, sys, cv2, numpy as np, onnxruntime as ort
from decode import decode
from scenes import CLASSES
s = ort.InferenceSession(sys.argv[1], providers=["CPUExecutionProvider"]); exact = 0
L = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "real_photos.json"), encoding="utf8"))
for r in L:
    im = cv2.imread(glob.glob(f"{sys.argv[2]}/*{r['id']}*.jpg")[0]); h, w = im.shape[:2]
    W, H = (480, 640) if h >= w else (640, 480); k = min(W / w, H / h)
    c = np.full((H, W, 3), 0, np.uint8); a = cv2.resize(im, (int(w * k), int(h * k)), interpolation=cv2.INTER_AREA); c[:a.shape[0], :a.shape[1]] = a
    d = decode(s.run(None, {"image": c[..., ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255})[0][0], .35)
    got = [0] * 10; sure = [0] * 10
    for q in d: got[q["cls"]] += 1; sure[q["cls"]] += q["p"] > .75 and q["score"] > .5
    ok = got == r["counts"]; exact += ok
    n = lambda v: ", ".join(f"{x}x{CLASSES[i]}" for i, x in enumerate(v) if x) or "nothing"
    print(f"{r['id']}  truth {n(r['counts']):32} found {n(got):40} counted {n(sure):36} {'OK' if ok else ''}")
    if len(sys.argv) > 3:
        for q in d:
            cv2.polylines(c, [np.int32(q["quad"])], True, (90, 230, 90), 1, cv2.LINE_AA); cv2.circle(c, (int(q["x"]), int(q["y"])), 3, (0, 220, 255), -1); cv2.putText(c, f"{CLASSES[q['cls']]} {q['p']:.2f}", (int(q["x"]) + 4, int(q["y"])), 0, .4, (0, 0, 255), 1, cv2.LINE_AA)
        os.makedirs(sys.argv[3], exist_ok=True); cv2.imwrite(f"{sys.argv[3]}/{r['id']}.jpg", c)
print(f"{exact}/{len(L)} photos exactly right")
