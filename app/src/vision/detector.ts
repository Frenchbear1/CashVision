import { signal } from "@preact/signals";
import type { Detection } from "./decode";
import type { FromWorker, ToWorker } from "./detector.worker";
import { USD } from "./money";

/** Built with VITE_PREVIEW=1 when there is no trained model to ship: the camera and screens work, counting does not. */
export const preview = !!import.meta.env.VITE_PREVIEW;
export const modelState = signal<"idle" | "loading" | "ready" | "failed">("idle");
export const modelError = signal("");
export const backend = signal("");

/**
 * Network input: the shape of the picture, sides divisible by 32. Video is read at about 480 x 640 to stay quick;
 * a photo at about 720 x 960, which finds a quarter more bills in a heap and misreads fewer.
 */
export function inputSize(w: number, h: number, photo = false) {
  const area = photo ? 691200 : 307200;
  const r = Math.min(2.2, Math.max(1 / 2.2, w / h)), side = (v: number) => Math.max(256, Math.round(v / 32) * 32);
  return { w: side(Math.sqrt(area * r)), h: side(Math.sqrt(area / r)) };
}

class Detector {
  private worker: Worker | null = null;
  private waiting = new Map<number, { ok: (r: { dets: Detection[]; ms: number }) => void; no: (e: Error) => void }>();
  private id = 0;
  load() {
    if (this.worker || preview) return;
    modelState.value = "loading";
    this.worker = new Worker(new URL("./detector.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = ({ data: m }: MessageEvent<FromWorker>) => {
      if (m.type === "ready") { backend.value = m.backend; modelState.value = "ready"; }
      else if (m.type === "result") { this.waiting.get(m.id)?.ok(m); this.waiting.delete(m.id); }
      else this.fail(m.message);
    };
    this.worker.onerror = e => this.fail(e.message || "The recognition engine stopped");
    this.worker.postMessage({ type: "load", model: USD.model, base: new URL(import.meta.env.BASE_URL, location.href).href } satisfies ToWorker);
  }
  retry() { this.worker?.terminate(); this.worker = null; this.load(); }
  private fail(message: string) {
    modelError.value = message; modelState.value = "failed";
    for (const w of this.waiting.values()) w.no(new Error(message));
    this.waiting.clear();
  }
  detect(image: ImageBitmap, photo = false) {
    const { w, h } = inputSize(image.width, image.height, photo), id = ++this.id;
    return new Promise<{ dets: Detection[]; ms: number }>((ok, no) => {
      if (!this.worker || modelState.value !== "ready") { image.close(); no(new Error("Not ready")); return; }
      this.waiting.set(id, { ok, no });
      this.worker.postMessage({ type: "frame", id, image, w, h, photo } satisfies ToWorker, [image]);
    });
  }
}
export const detector = new Detector();
