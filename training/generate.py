"""usage: python generate.py <raw-dir> <out-dir> <count> [seed] [workers]"""
import os
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")          # otherwise each worker reserves about 700 MB
import pickle, sys, time, cv2, numpy as np
from multiprocessing import Pool
from scenes import Assets, make_scene
A = None
def polite():
    """Below-normal priority: generation should never slow down whatever else is running."""
    if os.name == "nt":
        import ctypes; k = ctypes.windll.kernel32; k.GetCurrentProcess.restype = ctypes.c_void_p; k.SetPriorityClass(ctypes.c_void_p(k.GetCurrentProcess()), 0x4000)
    else: os.nice(10)
def init(cache):
    global A; polite(); A = pickle.load(open(cache, "rb"))
def one(a):
    out, i, seed = a
    cv2.setNumThreads(1)
    if os.path.exists(f"{out}/{i:06d}.npy"): return 0
    im, lab, core, kind = make_scene(A, np.random.default_rng([seed, i]))
    cv2.imwrite(f"{out}/{i:06d}.jpg", im, [cv2.IMWRITE_JPEG_QUALITY, int(np.random.default_rng(i).integers(60, 96))])
    cv2.imwrite(f"{out}/{i:06d}.png", core)
    np.save(f"{out}/{i:06d}.npy", lab); return 1
if __name__ == "__main__":
    raw, out, n = sys.argv[1], sys.argv[2], int(sys.argv[3]); seed = int(sys.argv[4]) if len(sys.argv) > 4 else 0
    w = int(sys.argv[5]) if len(sys.argv) > 5 else 10
    os.makedirs(out, exist_ok=True); t = time.time()
    cache = raw + "/assets.pkl"
    if not os.path.exists(cache): pickle.dump(Assets(raw), open(cache, "wb"))
    cv2.setNumThreads(1)
    with Pool(w, init, (cache,)) as p:
        done = sum(p.imap_unordered(one, ((out, i, seed) for i in range(n)), chunksize=16))
    print(f"{done} scenes in {time.time() - t:.0f}s ({done / (time.time() - t):.1f}/s)")
