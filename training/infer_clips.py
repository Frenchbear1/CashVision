"""usage: python infer_clips.py <model.onnx> <clips-dir>   Writes dets.json beside each clip for app/tests/clips.eval.ts"""
import sys, glob, json, cv2, numpy as np, onnxruntime as ort, time
from decode import decode
s = ort.InferenceSession(sys.argv[1], providers=["CPUExecutionProvider"]); ms = []
for d in sorted(glob.glob(sys.argv[2] + "/*/")):
    out = []
    for f in sorted(glob.glob(d + "*.jpg")):
        x = cv2.imread(f)[..., ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255
        t = time.time(); y = s.run(None, {"image": x})[0][0]; ms.append(time.time() - t)
        out.append([dict(score=round(q["score"], 4), probs=[round(float(p), 5) for p in q["probs"]], x=float(q["x"]), y=float(q["y"]), vis=round(q["vis"], 3), quad=[dict(x=round(float(a), 2), y=round(float(b), 2)) for a, b in q["quad"]]) for q in decode(y, .18)])
    json.dump(out, open(d + "dets.json", "w"))
print(f"{len(ms)} frames, median {np.median(ms) * 1000:.0f} ms on this CPU")
