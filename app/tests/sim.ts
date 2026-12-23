import type { Detection } from "../src/vision/decode";
import type { Pt, Quad } from "../src/vision/geometry";

/** A tiny physical world: items with known identity, seen by an imperfect detector. */
export interface Item { d: number; x: number; y: number; a: number; L: number; vis?: number; hide?: boolean }
export const FRAME = { w: 480, h: 640 };
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function quadOf(i: Item): Quad {
  const w = i.L / 2, h = i.d < 6 ? w * 0.425 : w, c = Math.cos(i.a), s = Math.sin(i.a);
  const p = (x: number, y: number): Pt => ({ x: i.x + x * c - y * s, y: i.y + x * s + y * c });
  return i.d < 6 ? [p(-w, -h), p(w, -h), p(w, h), p(-w, h)] : [{ x: i.x - w, y: i.y - w }, { x: i.x + w, y: i.y - w }, { x: i.x + w, y: i.y + w }, { x: i.x - w, y: i.y + w }];
}
export interface Noise { miss: number; jitter: number; confuse: number }
export function see(items: Item[], r: () => number, n: Noise = { miss: 0.06, jitter: 0.012, confuse: 0.04 }): Detection[] {
  const out: Detection[] = [];
  for (const i of items) {
    if (i.hide || i.x < 0 || i.y < 0 || i.x > FRAME.w || i.y > FRAME.h || r() < n.miss) continue;
    const j = () => (r() - 0.5) * 2 * n.jitter * i.L * (i.vis && i.vis < 0.4 ? 2 : 1);
    const wrong = r() < n.confuse, lo = i.d < 6 ? 0 : 6, k = i.d < 6 ? 6 : 4, c = wrong ? lo + Math.floor(r() * k) : i.d;
    const probs = Array.from({ length: 10 }, (_, q) => (q === c ? (wrong ? 0.6 : 0.93) : q === i.d ? 0.3 : 0.01)); const s = probs.reduce((a, b) => a + b, 0);
    let q = quadOf(i).map(p => ({ x: p.x + j(), y: p.y + j() })) as Quad;
    if (i.d < 6 && r() < 0.1) q = [q[2], q[3], q[0], q[1]];
    out.push({ score: 0.6 + r() * 0.35, probs: probs.map(p => p / s), x: i.x + j(), y: i.y + j(), quad: q, vis: i.vis ?? 1 });
  }
  return out.sort((a, b) => b.score - a.score);
}
