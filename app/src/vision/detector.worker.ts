/// <reference lib="webworker" />
/** Runs the network off the main thread so the interface never waits for it. */
import * as ort from "onnxruntime-web/webgpu";
import { CHANNELS, decode, duplicate, type Detection } from "./decode";
import { settleCoinSizes } from "./coinsize";

export type ToWorker =
  | { type: "load"; model: string; base: string }
  | { type: "frame"; id: number; image: ImageBitmap; w: number; h: number; deep: boolean };
export type FromWorker =
  | { type: "ready"; backend: string }
  | { type: "failed"; message: string }
  | { type: "result"; id: number; dets: Detection[]; ms: number };

const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
let session: ort.InferenceSession | null = null;
let canvas: OffscreenCanvas | null = null;

async function load(model: string, base: string) {
  ort.env.wasm.wasmPaths = base + "ort/";
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  const bytes = await fetch(base + model).then(r => { if (!r.ok) throw new Error(`Model download failed (${r.status})`); return r.arrayBuffer(); });
  const gpu = "gpu" in navigator && (await (navigator as any).gpu.requestAdapter().catch(() => null));
  for (const ep of gpu ? ["webgpu", "wasm"] : ["wasm"]) {
    try {
      const s = await ort.InferenceSession.create(bytes.slice(0), { executionProviders: [ep], graphOptimizationLevel: "all" });
      session = s;
      await infer(new Float32Array(3 * 640 * 480), 480, 640, 0.9);      // warm up: compile shaders before the first real frame
      return ep;
    } catch (e) { session = null; if (ep === "wasm") throw e; }
  }
  throw new Error("No way to run the model on this device");
}
async function infer(x: Float32Array, w: number, h: number, thr: number) {
  const input = new ort.Tensor("float32", x, [1, 3, h, w]);
  const out = await session!.run({ image: input });
  const t = out.out, data = (await t.getData()) as Float32Array;
  if (t.dims[1] !== CHANNELS) throw new Error("Unexpected model output");
  const dets = decode(data, t.dims[2], t.dims[3], thr);
  t.dispose(); input.dispose();
  return dets;
}
function pixels(img: ImageBitmap, sx: number, sy: number, sw: number, sh: number, w: number, h: number) {
  if (!canvas || canvas.width !== w || canvas.height !== h) canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const p = g.getImageData(0, 0, w, h).data, n = w * h, x = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { x[i] = p[j] / 255; x[i + n] = p[j + 1] / 255; x[i + 2 * n] = p[j + 2] / 255; }
  return x;
}

/**
 * Stills can afford a second, closer look: four overlapping tiles at twice the detail.
 * Tiles are authoritative for small items, the whole view for anything a tile would cut.
 */
async function deepLook(img: ImageBitmap, w: number, h: number) {
  const whole = await infer(pixels(img, 0, 0, img.width, img.height, w, h), w, h, 0.3);
  if (img.width < w * 1.4) return whole;
  const kept: Detection[] = [], f = 0.58, tw = img.width * f, th = img.height * f;
  for (const ty of [0, 1]) for (const tx of [0, 1]) {
    const ox = tx * (img.width - tw), oy = ty * (img.height - th);
    for (const d of await infer(pixels(img, ox, oy, tw, th, w, h), w, h, 0.3)) {
      const edge = d.quad.some(p => (tx && p.x < 3) || (!tx && p.x > w - 3) || (ty && p.y < 3) || (!ty && p.y > h - 3));
      const at = (x: number, y: number) => ({ x: ((x / w) * tw + ox) * (w / img.width), y: ((y / h) * th + oy) * (h / img.height) });
      if (!edge) kept.push({ ...d, ...at(d.x, d.y), quad: d.quad.map(p => at(p.x, p.y)) as Detection["quad"] });
    }
  }
  const out: Detection[] = [];
  for (const d of [...kept, ...whole].sort((a, b) => b.score - a.score)) if (!out.some(o => duplicate(d, o))) out.push(d);
  return out;
}

self.onmessage = async ({ data: m }: MessageEvent<ToWorker>) => {
  if (m.type === "load") {
    try { post({ type: "ready", backend: await load(m.model, m.base) }); }
    catch (e) { post({ type: "failed", message: e instanceof Error ? e.message : String(e) }); }
    return;
  }
  const t = performance.now();
  try {
    const dets = m.deep ? await deepLook(m.image, m.w, m.h) : await infer(pixels(m.image, 0, 0, m.image.width, m.image.height, m.w, m.h), m.w, m.h, 0.18);
    post({ type: "result", id: m.id, dets: settleCoinSizes(dets), ms: performance.now() - t });
  } catch (e) { post({ type: "failed", message: e instanceof Error ? e.message : String(e) }); }
  finally { m.image.close(); }
};
