export interface Pt { x: number; y: number }
export type Quad = [Pt, Pt, Pt, Pt];
/** Similarity transform: x' = a x - b y + tx, y' = b x + a y + ty */
export interface Motion { a: number; b: number; tx: number; ty: number; inliers: number; total: number }

export const dist = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
export const center = (q: Quad): Pt => ({ x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4, y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4 });
export const longSide = (q: Quad) => Math.max(1, (dist(q[0], q[1]) + dist(q[3], q[2])) / 2);
export const shortSide = (q: Quad) => Math.max(1, (dist(q[0], q[3]) + dist(q[1], q[2])) / 2);
export const half = (q: Quad): Quad => [q[2], q[3], q[0], q[1]];
const err = (a: Quad, b: Quad) => (dist(a[0], b[0]) + dist(a[1], b[1]) + dist(a[2], b[2]) + dist(a[3], b[3])) / 4;

/** Mean corner error as a fraction of bill length. A half-turn is the same rectangle. */
export function cornerError(a: Quad, b: Quad): { e: number; flipped: boolean } {
  const L = (longSide(a) + longSide(b)) / 2, d = err(a, b) / L, f = err(a, half(b)) / L;
  return f < d ? { e: f, flipped: true } : { e: d, flipped: false };
}
export const apply = (m: Motion, p: Pt): Pt => ({ x: m.a * p.x - m.b * p.y + m.tx, y: m.b * p.x + m.a * p.y + m.ty });
export const applyQuad = (m: Motion, q: Quad): Quad => [apply(m, q[0]), apply(m, q[1]), apply(m, q[2]), apply(m, q[3])];
export const mapQuad = (q: Quad, f: (p: Pt, i: number) => Pt): Quad => [f(q[0], 0), f(q[1], 1), f(q[2], 2), f(q[3], 3)];

/**
 * How did the camera move? Every pair of matched items proposes a motion, and the one most
 * items agree on wins. Items that disagree were moved by hand.
 */
export function estimateMotion(pairs: { from: Pt; to: Pt; size: number }[]): Motion | null {
  const n = pairs.length;
  if (n < 3) return null;
  let best: Motion | null = null;
  const step = Math.max(1, Math.floor((n * (n - 1)) / 2 / 160));
  let k = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (k++ % step) continue;
    const m = fit([pairs[i], pairs[j]]);
    if (!m) continue;
    let c = 0;
    for (const p of pairs) if (dist(apply(m, p.from), p.to) < Math.max(3, p.size * 0.12)) c++;
    if (!best || c > best.inliers) best = { ...m, inliers: c, total: n };
  }
  if (!best) return null;
  const good = pairs.filter(p => dist(apply(best!, p.from), p.to) < Math.max(3, p.size * 0.12));
  const r = fit(good);
  return r ? { ...r, inliers: good.length, total: n } : best;
}
function fit(ps: { from: Pt; to: Pt }[]): Motion | null {
  const n = ps.length;
  let fx = 0, fy = 0, gx = 0, gy = 0;
  for (const p of ps) { fx += p.from.x; fy += p.from.y; gx += p.to.x; gy += p.to.y; }
  fx /= n; fy /= n; gx /= n; gy /= n;
  let s = 0, a = 0, b = 0;
  for (const p of ps) {
    const x = p.from.x - fx, y = p.from.y - fy, u = p.to.x - gx, v = p.to.y - gy;
    s += x * x + y * y; a += x * u + y * v; b += x * v - y * u;
  }
  if (s < 25) return null;
  a /= s; b /= s;
  const k = Math.hypot(a, b);
  if (k < 0.7 || k > 1.4) return null;
  return { a, b, tx: gx - a * fx + b * fy, ty: gy - b * fx - a * fy, inliers: n, total: n };
}

/** Minimum-cost assignment. Entries at or above `limit` are never assigned. */
export function assign(cost: number[][], limit: number): [number, number][] {
  const n = cost.length, m = n ? cost[0].length : 0;
  if (!n || !m) return [];
  const N = Math.max(n, m), at = (i: number, j: number) => (i < n && j < m ? Math.min(cost[i][j], limit) : limit);
  const u = new Float64Array(N + 1), v = new Float64Array(N + 1), p = new Int32Array(N + 1), way = new Int32Array(N + 1);
  for (let i = 1; i <= N; i++) {
    p[0] = i; let j0 = 0;
    const minv = new Float64Array(N + 1).fill(Infinity), used = new Uint8Array(N + 1);
    do {
      used[j0] = 1; const i0 = p[j0]; let delta = Infinity, j1 = 0;
      for (let j = 1; j <= N; j++) if (!used[j]) {
        const c = at(i0 - 1, j - 1) - u[i0] - v[j];
        if (c < minv[j]) { minv[j] = c; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= N; j++) if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      j0 = j1;
    } while (p[j0]);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const out: [number, number][] = [];
  for (let j = 1; j <= m; j++) { const i = p[j] - 1; if (i >= 0 && i < n && cost[i][j - 1] < limit) out.push([i, j - 1]); }
  return out;
}
