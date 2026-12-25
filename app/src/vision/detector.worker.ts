/// <reference lib="webworker" />
/** Runs the network off the main thread so the interface never waits for it. */
import type * as Ort from "onnxruntime-web/wasm";
import { CHANNELS, decode, type Detection } from "./decode";
import { settleCoinSizes } from "./coinsize";
import { webkit } from "../platform";

export type ToWorker =
  | { type: "load"; model: string; base: string }
  | { type: "frame"; id: number; image: ImageBitmap; w: number; h: number; photo: boolean };
export type FromWorker =
  | { type: "ready"; backend: string }
  | { type: "failed"; message: string }
  | { type: "result"; id: number; dets: Detection[]; ms: number };

const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
let ort: typeof Ort;
let session: Ort.InferenceSession | null = null;
let canvas: OffscreenCanvas | null = null;

async function load(model: string, base: string) {
  // The graphics runtime is compiled with Asyncify, which leaks memory in WebKit until iOS kills the page
  // (bugs.webkit.org/show_bug.cgi?id=304810). There the plain processor runtime is used, half the download.
  ort = webkit ? await import("onnxruntime-web/wasm") : await import("onnxruntime-web/webgpu") as unknown as typeof Ort;
  ort.env.wasm.wasmPaths = base + "ort/";
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  const bytes = await fetch(base + model).then(r => { if (!r.ok) throw new Error(`Model download failed (${r.status})`); return r.arrayBuffer(); });
  const gpu = !webkit && "gpu" in navigator && (await (navigator as any).gpu.requestAdapter().catch(() => null));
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
function pixels(img: ImageBitmap, w: number, h: number) {
  if (!canvas || canvas.width !== w || canvas.height !== h) canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, w, h);
  const p = g.getImageData(0, 0, w, h).data, n = w * h, x = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { x[i] = p[j] / 255; x[i + n] = p[j + 1] / 255; x[i + 2 * n] = p[j + 2] / 255; }
  return x;
}

self.onmessage = async ({ data: m }: MessageEvent<ToWorker>) => {
  if (m.type === "load") {
    try { post({ type: "ready", backend: await load(m.model, m.base) }); }
    catch (e) { post({ type: "failed", message: e instanceof Error ? e.message : String(e) }); }
    return;
  }
  const t = performance.now();
  try {
    const dets = await infer(pixels(m.image, m.w, m.h), m.w, m.h, m.photo ? 0.35 : 0.18);
    post({ type: "result", id: m.id, dets: settleCoinSizes(dets), ms: performance.now() - t });
  } catch (e) { post({ type: "failed", message: e instanceof Error ? e.message : String(e) }); }
  finally { m.image.close(); }
};
