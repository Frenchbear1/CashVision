import { BILL_COUNT } from "./money";
import { cornerError, dist, longSide, type Quad } from "./geometry";

export interface Detection {
  /** How sure the model is that a separate item is here at all. */
  score: number;
  /** Probability of each denomination. */
  probs: number[];
  /** Most interior visible point, in frame pixels. */
  x: number; y: number;
  /** All four corners, including the ones that are covered. */
  quad: Quad;
  /** Share of the item that is visible, 0..1 */
  vis: number;
}
export const CHANNELS = 20;
const STRIDE = 8;
export const best = (p: number[]) => { let k = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[k]) k = i; return k; };
const sig = (v: number) => 1 / (1 + Math.exp(-v));

/** Read peaks out of the raw network output. Mirrors training/decode.py. */
export function decode(o: Float32Array, H: number, W: number, thr: number, max = 300): Detection[] {
  const N = H * W, logit = Math.log(thr / (1 - thr)), peaks: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, v = o[i];
    if (v <= logit) continue;
    let top = true;
    for (let dy = -1; dy <= 1 && top; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx;
      if ((dy || dx) && yy >= 0 && yy < H && xx >= 0 && xx < W && o[yy * W + xx] > v) { top = false; break; }
    }
    if (top) peaks.push(i);
  }
  peaks.sort((a, b) => o[b] - o[a]);
  const out: Detection[] = [];
  for (const i of peaks.slice(0, max)) {
    const cx = (i % W) * STRIDE + 3.5, cy = Math.floor(i / W) * STRIDE + 3.5;
    const probs: number[] = []; let mx = -Infinity, sum = 0;
    for (let c = 0; c < 10; c++) mx = Math.max(mx, o[(1 + c) * N + i]);
    for (let c = 0; c < 10; c++) { const e = Math.exp(o[(1 + c) * N + i] - mx); probs.push(e); sum += e; }
    for (let c = 0; c < 10; c++) probs[c] /= sum;
    const q = [0, 1, 2, 3].map(k => ({ x: cx + 64 * o[(11 + 2 * k) * N + i], y: cy + 64 * o[(12 + 2 * k) * N + i] })) as Quad;
    const d = { score: sig(o[i]), probs, x: cx, y: cy, quad: q, vis: sig(o[19 * N + i]) };
    if (!out.some(u => duplicate(d, u))) out.push(d);
  }
  return out;
}

/** Two peaks on one item. Bills must agree on all four corners, so a tight fan survives. */
export function duplicate(a: Detection, b: Detection): boolean {
  const ca = best(a.probs) >= BILL_COUNT, cb = best(b.probs) >= BILL_COUNT;
  if (ca !== cb) return false;
  return ca ? dist(a, b) < 0.35 * longSide(b.quad) : cornerError(a.quad, b.quad).e < 0.035;
}
