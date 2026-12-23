import { BILL_COUNT, DENOMS } from "./money";
import { best, type Detection } from "./decode";
import { longSide, shortSide } from "./geometry";

/**
 * Coins are easiest to tell apart by size, but size in pixels means nothing on its own.
 * All coins lie on one surface, so one pixels-per-millimetre plane has to explain every
 * coin at once. Find the plane that agrees best with what the network saw, then use it
 * to settle the coins the network was unsure about.
 */
export function settleCoinSizes(dets: Detection[], sigma = 0.05): Detection[] {
  const idx = dets.map((d, i) => ({ d, i })).filter(o => best(o.d.probs) >= BILL_COUNT);
  if (idx.length < 3) return dets;
  const K = DENOMS.length - BILL_COUNT, mm = DENOMS.slice(BILL_COUNT).map(d => d.mm);
  const c = idx.map(({ d }) => {
    // the long axis survives camera tilt; edges cut by the frame do not matter much here
    const px = Math.max(longSide(d.quad), shortSide(d.quad));
    let s = 0; const p = d.probs.slice(BILL_COUNT); for (const v of p) s += v;
    return { x: d.x / 640, y: d.y / 640, px, p: p.map(v => v / Math.max(s, 1e-6)) };
  });
  type Plane = [number, number, number];
  const at = (s: Plane, o: { x: number; y: number }) => Math.max(1e-3, s[0] + s[1] * o.x + s[2] * o.y);
  const like = (r: number, g: number) => Math.exp(-(r * r) / (2 * g * g)) + 0.02;
  const score = (s: Plane, g = sigma) => {
    let t = 0;
    for (const o of c) { let v = 0; for (let k = 0; k < K; k++) v += o.p[k] * like(Math.log(o.px / (mm[k] * at(s, o))), g); t += Math.log(v); }
    return t;
  };
  let plane: Plane = [1, 0, 0], top = -Infinity;
  const refine = (s: Plane): Plane => {
    for (let it = 0; it < 7; it++) {
      const sig = Math.max(sigma, 0.12 * 0.75 ** it);   // start loose, tighten
      // weighted least squares for scale = a + b x + c y, tilt lightly held at zero
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], r = [0, 0, 0], hold = c.length * 0.001;
      for (const o of c) {
        const w = mm.map((m, k) => o.p[k] * Math.exp(-(Math.log(o.px / (m * at(s, o))) ** 2) / (2 * sig * sig)));
        for (let k = 0; k < K; k++) { const f = [1, o.x, o.y], y = o.px / mm[k]; for (let i = 0; i < 3; i++) { r[i] += w[k] * f[i] * y; for (let j = 0; j < 3; j++) A[i][j] += w[k] * f[i] * f[j]; } }
      }
      A[1][1] += hold; A[2][2] += hold;
      const n = solve3(A, r); if (!n) break; s = n;
    }
    return s;
  };
  // A camera is rarely square to the floor, so every guess is tried with several tilts too.
  const seeds = new Map<string, Plane>();
  for (const o of c) for (let k = 0; k < K; k++) if (o.p[k] > 0.08) for (const u of [-0.25, 0, 0.25]) for (const v of [-0.5, -0.25, 0, 0.25, 0.5]) {
    const s = o.px / mm[k] / (1 + u * (o.x - 0.375) + v * (o.y - 0.5));
    seeds.set(`${Math.round(Math.log(s) * 30)},${u},${v}`, [s * (1 - u * 0.375 - v * 0.5), s * u, s * v]);
  }
  const ranked = [...seeds.values()].map(s => ({ s, v: score(s, 0.08) })).sort((a, b) => b.v - a.v).slice(0, 12);
  for (const { s } of ranked) { const f = refine(s), v = score(f); if (v > top) { top = v; plane = f; } }
  const fits = c.filter(o => mm.some(m => Math.abs(Math.log(o.px / (m * at(plane, o)))) < 2 * sigma)).length;
  if (fits < c.length * 0.6) return dets;             // not one flat surface: leave the network alone
  const out = dets.slice();
  idx.forEach(({ d, i }, n) => {
    const o = c[n], q = o.p.map((p, k) => (p + 0.01) * (Math.exp(-(Math.log(o.px / (mm[k] * at(plane, o))) ** 2) / (2 * sigma * sigma)) + 0.05));
    let s = 0; for (const v of q) s += v;
    out[i] = { ...d, probs: d.probs.map((_, k) => (k < BILL_COUNT ? 0 : q[k - BILL_COUNT] / s)) };
  });
  return out;
}
function solve3(A: number[][], r: number[]): [number, number, number] | null {
  const m = A.map((row, i) => [...row, r[i]]);
  for (let i = 0; i < 3; i++) {
    let p = i; for (let j = i + 1; j < 3; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j;
    if (Math.abs(m[p][i]) < 1e-9) return null;
    [m[i], m[p]] = [m[p], m[i]];
    for (let j = 0; j < 3; j++) if (j !== i) { const f = m[j][i] / m[i][i]; for (let k = i; k < 4; k++) m[j][k] -= f * m[i][k]; }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}
