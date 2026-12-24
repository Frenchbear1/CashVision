/** One count, from Start to Save. Joins the camera, the detector and the tracker. */
import { computed, signal } from "@preact/signals";
import { detector, inputSize, modelState } from "./vision/detector";
import { Tracker, type Track } from "./vision/tracker";
import { isBill } from "./vision/money";
import { history, settings, type SavedCount } from "./state";
import { counted, finished } from "./feedback";

export type Stage = "idle" | "scanning" | "paused" | "review";
export const stage = signal<Stage>("idle");
export const tracker = new Tracker();
/** Bumped whenever the count or the review list may have changed. */
export const tick = signal(0);
export const latency = signal(0);
export const hint = signal("");
export const frozen = signal<string | null>(null);         // still image under review
export const busy = signal(false);

export const tally = computed(() => { tick.value; return tracker.tally(); });
export const unsure = computed(() => { tick.value; return tracker.uncertain(); });
export const inView = computed(() => { tick.value; return tracker.inView(clock()).length; });

let source: HTMLVideoElement | null = null, running = 0, lastChange = 0, empty = 0, frame = { w: 480, h: 640 };
/** Tracker time stands still while paused, so nothing expires behind the user's back. */
let offset = 0, stoppedAt = 0;
export const clock = () => (stoppedAt || performance.now()) - offset;
const hold = () => { if (!stoppedAt) stoppedAt = performance.now(); };
const resume = () => { if (stoppedAt) { offset += performance.now() - stoppedAt; stoppedAt = 0; } };
export const frameSize = () => frame;

export function begin(video: HTMLVideoElement) {
  if (stage.value === "idle") { tracker.reset(); clearStill(); }
  source = video; lastChange = performance.now(); resume();
  stage.value = "scanning"; tick.value++;
  if (settings.value.mode !== "tap") void loop(++running);
}
export function pause() { running++; hold(); stage.value = "paused"; tick.value++; }
export function finish() { running++; hold(); hint.value = ""; stage.value = "review"; finished(); tick.value++; }
export function discard() { running++; tracker.reset(); clearStill(); hint.value = ""; stoppedAt = 0; offset = 0; stage.value = "idle"; tick.value++; }
export function save(note = "") {
  const t = tracker.tally();
  const c: SavedCount = { id: crypto.randomUUID?.() ?? String(Date.now()), at: Date.now(), ...t, unsure: tracker.uncertain().length, note };
  history.value = [c, ...history.value];
  discard();
  return c;
}
function clearStill() { if (frozen.value) URL.revokeObjectURL(frozen.value); frozen.value = null; }

async function loop(run: number) {
  while (run === running) {
    if (!source || source.readyState < 2 || document.hidden || modelState.value !== "ready") { await sleep(80); continue; }
    try {
      const at = clock(), image = await createImageBitmap(source);
      frame = inputSize(image.width, image.height);
      const { dets, ms } = await detector.detect(image);
      if (run !== running) return;
      latency.value = latency.value ? latency.value * 0.9 + ms * 0.1 : ms;
      take(dets, at);
    } catch { await sleep(200); }
    await sleep(0);
  }
}
function take(dets: Parameters<Tracker["update"]>[0], at: number) {
  const before = new Map(tracker.tracks.filter(t => t.counted).map(t => [t.id, 1]));
  tracker.opts.policy = settings.value.policy; tracker.opts.confidence = settings.value.confidence;
  tracker.update(dets, at, frame);
  const added = tracker.tracks.filter(t => t.counted && !before.has(t.id));
  if (added.length) { counted(!isBill(tracker.denomOf(added[0]))); lastChange = performance.now(); }
  empty = dets.length ? 0 : empty + 1;
  guide();
  tick.value++;
  if (settings.value.autoFinish && tracker.tally().items > 0 && !tracker.uncertain().length && performance.now() - lastChange > 3500) finish();
}
/** One plain sentence about what would help, or nothing at all. */
function guide() {
  const n = tracker.uncertain(), red = tracker.tracks.some(t => t.conflict && !t.removed);
  hint.value = red ? "Spread these apart a little"
    : n.length > 2 ? "Move closer or add light"
    : n.length ? "Tilt or separate the yellow one"
    : empty > 20 ? "Point at bills or coins" : "";
}

/** Tap to scan: one full-resolution look instead of a running video. */
export async function capture(img: ImageBitmapSource, fresh: boolean) {
  busy.value = true;
  try {
    const image = await createImageBitmap(img, { imageOrientation: "from-image" });
    if (fresh) { tracker.reset(); }
    clearStill();
    const s = Math.min(1, 1600 / Math.max(image.width, image.height)), c = document.createElement("canvas");
    c.width = image.width * s; c.height = image.height * s; c.getContext("2d")!.drawImage(image, 0, 0, c.width, c.height);
    frozen.value = await new Promise<string>(r => c.toBlob(b => r(URL.createObjectURL(b!)), "image/jpeg", 0.88));
    frame = inputSize(image.width, image.height, true);
    const { dets, ms } = await detector.detect(image, true);
    latency.value = ms;
    tracker.opts.confidence = settings.value.confidence; hold();
    tracker.still(dets, clock(), frame);
    stage.value = "review"; hint.value = ""; finished(); tick.value++;
  } finally { busy.value = false; }
}
export function correct(t: Track, d: number) { tracker.setDenomination(t.id, d, clock()); tick.value++; }
export function remove(t: Track, r = true) { tracker.setRemoved(t.id, r); tick.value++; }
export function addByHand(d: number) { tracker.addManual(d, clock()); tick.value++; }
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
