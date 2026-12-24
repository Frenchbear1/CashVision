import { clock, frameSize, stage, tracker } from "../session";
import { settings } from "../state";
import { DENOMS } from "../vision/money";
import { center, longSide, type Pt, type Quad } from "../vision/geometry";
import type { Look, Track } from "../vision/tracker";

export const COLORS: Record<Look, string> = { confirmed: "#4ade80", tracked: "#60a5fa", uncertain: "#fbbf24", conflict: "#f87171" };
interface Shown { quad: Quad; at: Pt; alpha: number; pop: number }
const shown = new Map<number, Shown>();
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Draws at display rate while detection runs at its own pace: outlines glide towards where
 * each item is predicted to be right now, so they stay glued to a moving hand.
 */
export function startOverlay(canvas: HTMLCanvasElement, media: () => { w: number; h: number } | null, onHit: (t: Track) => void) {
  const g = canvas.getContext("2d")!;
  let raf = 0, last = performance.now(), hits: { t: Track; at: Pt }[] = [];
  const draw = (now: number) => {
    raf = requestAnimationFrame(draw);
    const dt = Math.min(100, now - last); last = now;
    const dpr = Math.min(3, devicePixelRatio || 1), W = canvas.clientWidth, H = canvas.clientHeight;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); hits = [];
    const m = media();
    if (!m || stage.value === "idle") { shown.clear(); return; }
    // same mapping as object-fit: cover (video) or contain (still)
    const f = frameSize(), still = stage.value === "review", s = (still ? Math.min : Math.max)(W / m.w, H / m.h), ox = (W - m.w * s) / 2, oy = (H - m.h * s) / 2;
    const map = (p: Pt): Pt => ({ x: ox + (p.x / f.w) * m.w * s, y: oy + (p.y / f.h) * m.h * s });
    const t0 = clock(), glide = reduced.matches ? 1 : 1 - Math.exp(-dt / 38);
    const list = still ? tracker.tracks.filter(t => !t.removed && t.quad[0].x > -1e5 && t.phase !== "gone") : tracker.inView(t0);
    const alive = new Set(list.map(t => t.id));
    for (const id of shown.keys()) if (!alive.has(id)) shown.delete(id);
    if (!settings.value.overlay) return;
    for (const t of list) {
      const lead = still ? 0 : Math.min(160, t0 - t.seen), v = (p: Pt): Pt => map({ x: p.x + t.vel.x * lead, y: p.y + t.vel.y * lead });
      const q = t.quad.map(v) as Quad, at = v(t.anchor);
      let o = shown.get(t.id);
      if (!o) shown.set(t.id, (o = { quad: q, at, alpha: 0, pop: 0 }));
      const mix = (a: Pt, b: Pt): Pt => ({ x: a.x + (b.x - a.x) * glide, y: a.y + (b.y - a.y) * glide });
      o.quad = o.quad.map((p, i) => mix(p, q[i])) as Quad; o.at = mix(o.at, at);
      o.alpha += (1 - o.alpha) * glide; o.pop = t.counted ? Math.max(0, 1 - (t0 - t.countedAt) / 380) : 0;
      paint(t, o, tracker.look(t, t0)); hits.push({ t, at: o.at });
    }
    const crowded = hits.filter(h => h.t.bill).length > 9;
    for (const { t } of hits) label(t, shown.get(t.id)!, tracker.look(t, t0), crowded);
  };
  const paint = (t: Track, o: Shown, look: Look) => {
    const c = COLORS[look];
    g.globalAlpha = o.alpha; g.strokeStyle = c; g.lineWidth = 2; g.lineJoin = "round";
    g.beginPath();
    if (t.bill) { const r = 5; for (let i = 0; i < 4; i++) { const a = o.quad[i], b = o.quad[(i + 1) % 4], z = o.quad[(i + 3) % 4]; if (!i) g.moveTo((a.x + z.x) / 2, (a.y + z.y) / 2); g.arcTo(a.x, a.y, b.x, b.y, r); } g.closePath(); }
    else { const k = center(o.quad); g.ellipse(k.x, k.y, longSide(o.quad) / 2 + 1.5, Math.hypot(o.quad[3].x - o.quad[0].x, o.quad[3].y - o.quad[0].y) / 2 + 1.5, 0, 0, 7); }
    if (look === "uncertain" || look === "conflict") g.setLineDash([7, 5]);
    if (o.pop) { g.fillStyle = c; g.globalAlpha = o.alpha * o.pop * 0.35; g.fill(); g.globalAlpha = o.alpha; }
    g.shadowColor = "rgba(0,0,0,.55)"; g.shadowBlur = 3; g.stroke(); g.shadowBlur = 0; g.setLineDash([]); g.globalAlpha = 1;
  };
  const label = (t: Track, o: Shown, look: Look, crowded: boolean) => {
    const D = DENOMS[tracker.denomOf(t)], coin = !t.bill, small = coin || crowded, size = coin ? Math.max(10, Math.min(14, longSide(o.quad) * 0.32)) : crowded ? 11 : 15;
    const text = look === "conflict" ? (crowded ? "?" : "Overlap") : look === "uncertain" ? `${D.label}?` : D.label;
    const sub = small ? "" : ` ${t.id} · ${Math.round(tracker.confidenceOf(t) * 100)}%`;
    g.globalAlpha = o.alpha; g.textBaseline = "middle"; g.textAlign = "left";
    g.font = `700 ${size}px "Hanken Grotesk Variable", sans-serif`; const a = g.measureText(text).width;
    g.font = `500 11px "Hanken Grotesk Variable", sans-serif`; const b = sub ? g.measureText(sub).width + 3 : 0;
    const w = a + b + (small ? 8 : 14), h = size + (small ? 5 : 9), x = o.at.x - w / 2, y = o.at.y - h / 2;
    g.fillStyle = "rgba(17,18,20,.84)"; g.beginPath(); g.roundRect(x, y, w, h, h / 2.6); g.fill();
    g.fillStyle = COLORS[look]; g.font = `700 ${size}px "Hanken Grotesk Variable", sans-serif`; g.fillText(text, x + (small ? 4 : 7), o.at.y + 1);
    if (sub) { g.fillStyle = "rgba(255,255,255,.72)"; g.font = `500 11px "Hanken Grotesk Variable", sans-serif`; g.fillText(sub, x + 9 + a, o.at.y + 1); }
    g.globalAlpha = 1;
  };
  const tap = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect(), p = { x: e.clientX - r.left, y: e.clientY - r.top };
    const n = hits.map(h => ({ ...h, d: Math.hypot(h.at.x - p.x, h.at.y - p.y) })).sort((a, b) => a.d - b.d)[0];
    if (n && n.d < 44) onHit(n.t);
  };
  canvas.addEventListener("pointerup", tap);
  raf = requestAnimationFrame(draw);
  return () => { cancelAnimationFrame(raf); canvas.removeEventListener("pointerup", tap); };
}
