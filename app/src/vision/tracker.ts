/**
 * Persistent identity for every bill and coin.
 *
 * The total is a property of identities, never of detections: a detection can only move,
 * strengthen or create an identity, and only a *confirmed* identity carries money.
 */
import { DENOMS, isBill } from "./money";
import { best, type Detection } from "./decode";
import { apply, applyQuad, assign, center, cornerError, dist, estimateMotion, longSide, mapQuad, shortSide, type Motion, type Pt, type Quad } from "./geometry";

/**
 * together: every item can come back into view, so a familiar denomination reappearing is
 *           treated as the bill that vanished. Never counts one bill twice.
 * passing:  each item is shown once and put away, so anything new really is new.
 */
export type Policy = "together" | "passing";
export type Phase = "new" | "counted" | "unsure" | "hidden" | "gone";
/** What the overlay paints: green, blue, yellow, red. */
export type Look = "confirmed" | "tracked" | "uncertain" | "conflict";

export interface Track {
  id: number;
  quad: Quad; anchor: Pt; vel: Pt;
  /** Where it really was when last detected. Hands stop suddenly; predictions do not. */
  last: Quad;
  first: Quad;
  evidence: number[]; probs: number[];
  score: number; vis: number;
  hits: number; born: number; seen: number;
  phase: Phase;
  /** Accepted into the count. Stays true when the item leaves view. */
  counted: boolean;
  countedAt: number;
  /** Set by the user. Overrides the camera and is never changed by it. */
  manual: number | null;
  removed: boolean;
  conflict: boolean;
  /** How it left: swept out as the camera moved, or carried off by hand. */
  left: "panned" | "carried" | null;
  returnedAt: number;
  /** Which denomination family this is. A bill never turns into a coin. */
  bill: boolean;
}
export interface TrackerOptions { policy: Policy; confidence: number; hits: number;
  /** How fast looks at one item add up to certainty. Neighbouring frames repeat the same mistake, so slowly. */
  gain: number }
export interface Frame { w: number; h: number }

const LONG = 1e9;

export class Tracker {
  tracks: Track[] = [];
  motion: Motion | null = null;
  opts: TrackerOptions;
  private next = 1;
  private last = -1;
  /** Typical time between looks. A slow phone must not lose items between two of them. */
  private pace = 66;
  private get hideAfter() { return Math.min(1500, Math.max(260, this.pace * 2.6)); }
  /** When the camera was last seen sweeping. A pan can go unmeasured for a few frames at a time. */
  private panned = -LONG;
  private frame: Frame = { w: 480, h: 640 };
  constructor(opts: Partial<TrackerOptions> = {}) { this.opts = { policy: "together", confidence: 0.75, hits: 4, gain: 0.3, ...opts }; }

  denomOf(t: Track) { return t.manual ?? best(t.probs); }
  confidenceOf(t: Track) { return t.manual !== null ? 1 : t.probs[best(t.probs)]; }
  look(t: Track, now: number): Look {
    if (t.conflict && t.manual === null) return "conflict";
    if (!t.counted) return "uncertain";
    if (t.phase === "hidden" || now - t.returnedAt < 1800) return "tracked";
    return "confirmed";
  }
  reset() { this.tracks = []; this.next = 1; this.last = -1; this.motion = null; this.panned = -LONG; }

  update(dets: Detection[], now: number, frame: Frame): void {
    this.frame = frame;
    dets = dets.filter((d, i) => !dets.some((u, j) => (u.score > d.score || (u.score === d.score && j < i)) && sameSpot(d, u)));
    const dt = this.last < 0 ? 0 : Math.min(250, now - this.last);
    if (this.last >= 0) this.pace += (Math.min(1500, now - this.last) - this.pace) * 0.15;
    this.last = now;
    const live = this.tracks.filter(t => t.phase !== "gone");   // removed items too, or the camera would add them back
    const strong = dets.filter(d => d.score >= 0.4), weak = dets.filter(d => d.score < 0.4);

    // 1. strong detections against everything recently in view, then weak ones to keep identities alive
    const seen = new Set<Track>(), pairs: { from: Pt; to: Pt; size: number }[] = [];
    const visible = live.filter(t => now - t.seen < 900);
    const free = this.associate(visible, strong, now, dt, 1, seen, pairs);
    this.associate(visible.filter(t => !seen.has(t)), weak, now, dt, 0.7, seen, pairs);

    // 2. how the camera itself moved, so that items out of view keep their place in the world
    const m = estimateMotion(pairs);
    const panning = m && m.inliers >= 3 && m.inliers / m.total > 0.7 ? m : null;
    this.motion = panning;
    if (panning) { const c = { x: frame.w / 2, y: frame.h / 2 }; if (dist(apply(panning, c), c) > 0.004 * Math.max(frame.w, frame.h)) this.panned = now; }
    for (const t of this.tracks) {
      if (seen.has(t)) continue;
      if (panning) { t.quad = applyQuad(panning, t.quad); t.last = applyQuad(panning, t.last); t.anchor = apply(panning, t.anchor); t.vel = { x: 0, y: 0 }; }
      else if (now - t.seen < 300) this.shift(t, dt);
    }

    // 3. what is left may be an item that was covered or out of frame, now back where we expect it
    const lost = this.tracks.filter(t => !seen.has(t));
    const fresh = this.associate(lost, free, now, 0, 0.8, seen, null);

    // 4. genuinely new
    for (const d of fresh) if (d.score >= 0.5) seen.add(this.birth(d, now));

    // 5. life cycle
    for (const t of [...this.tracks]) {
      if (seen.has(t)) this.settle(t, now); else this.lose(t, now);
    }
    this.tracks = this.tracks.filter(t => t.counted || t.removed || t.phase === "unsure" || t.phase === "hidden" || now - t.seen < this.hideAfter * 1.35);
    this.tracks = this.tracks.filter(t => t.counted || t.removed || t.manual !== null || now - t.seen < 2500);
    this.findConflicts(now);
  }

  private associate(ts: Track[], ds: Detection[], now: number, dt: number, slack: number, seen: Set<Track>, pairs: { from: Pt; to: Pt; size: number }[] | null): Detection[] {
    if (!ts.length || !ds.length) return ds;
    const cost = ts.map(t => {
      const p = this.predict(t, dt);
      return ds.map(d => this.cost(t, p, d, now, slack));
    });
    const used = new Set<number>();
    for (const [i, j] of assign(cost, 1)) {
      const t = ts[i], d = ds[j];
      pairs?.push({ from: t.anchor, to: { x: d.x, y: d.y }, size: longSide(t.quad) });
      this.absorb(t, d, now, dt); seen.add(t); used.add(j);
    }
    return ds.filter((_, j) => !used.has(j));
  }
  private predict(t: Track, dt: number): Quad { return mapQuad(t.quad, p => ({ x: p.x + t.vel.x * dt, y: p.y + t.vel.y * dt })); }

  /** Read clearly and often enough that a different denomination must be a different bill. */
  private wellRead(t: Track) { return t.hits >= 10 && t.probs[best(t.probs)] > 0.93; }

  /** Counted and seen long enough that a clearly different reading nearby is its neighbour, not itself. */
  private locked(t: Track) { return t.counted && t.hits >= 10; }

  /** 0 is a perfect match, 1 or more is impossible. */
  private cost(t: Track, p: Quad, d: Detection, now: number, slack: number): number {
    const c = best(d.probs);
    if (isBill(c) !== t.bill) return LONG;
    const away = Math.min(1, (now - t.seen) / 900);
    let same = 0; for (let k = 0; k < t.probs.length; k++) same += Math.sqrt(t.probs[k] * d.probs[k]);
    const looks = 1 - same;
    if (t.bill) {
      // an identity we have already read as a $20 may not slide onto the $1 next to it
      const own = best(t.probs), other = c !== own && d.probs[c] > 0.55 && d.probs[own] < 0.25 && t.hits >= this.opts.hits;
      const e = Math.min(cornerError(p, d.quad).e, cornerError(t.last, d.quad).e), limit = other ? (this.wellRead(t) || this.locked(t) ? 0 : 0.05) : (0.3 + 0.12 * away) * slack * (this.opts.policy === "passing" && c === own ? 2 : 1);   // bills put away one by one move fast
      if (e >= limit) return LONG;
      return (e / limit) * 0.65 + looks * 0.45;
    }
    const D = longSide(p), at = center(d.quad), e = Math.min(dist(center(p), at), dist(center(t.last), at)) / D, limit = 0.75 * slack;
    if (e > limit) return LONG;
    return (e / limit) * 0.7 + looks * 0.4;
  }

  private absorb(t: Track, d: Detection, now: number, dt: number) {
    let q = d.quad;
    if (t.bill && cornerError(t.quad, q).flipped) q = [q[2], q[3], q[0], q[1]];
    const gap = now - t.seen, was = center(t.quad), is = center(q);
    if (gap > this.hideAfter && t.counted) { t.returnedAt = now; t.vel = { x: 0, y: 0 }; }
    else if (dt > 0) {
      const g = Math.max(dt, gap), k = 0.5;
      t.vel = { x: t.vel.x * (1 - k) + ((is.x - was.x) / g) * k, y: t.vel.y * (1 - k) + ((is.y - was.y) / g) * k };
    }
    // corners we cannot see are estimates, so lean on history when little is visible
    const move = dist(was, is) / longSide(q), k = Math.min(1, 0.35 + 0.4 * d.vis + move * 4);
    t.quad = mapQuad(t.quad, (p, i) => ({ x: p.x + (q[i].x - p.x) * k, y: p.y + (q[i].y - p.y) * k }));
    t.anchor = { x: d.x, y: d.y }; t.last = t.quad;
    t.score = t.score * 0.6 + d.score * 0.4; t.vis = d.vis;
    // neighbouring frames are not independent looks, so old evidence fades and no single frame decides
    const w = 0.35 + 0.65 * Math.min(1, d.vis * 2);
    // a counted bill keeps its value while all that shows is a faint sliver that reads differently
    const faint = this.locked(t) && t.bill && best(d.probs) !== best(t.probs) && (d.score < 0.5 || d.vis < 0.2);
    if (!faint) t.evidence = t.evidence.map((e, i) => e * 0.88 + Math.log(d.probs[i] + 0.02) * w);
    t.probs = soft(t.evidence.map(e => e * this.opts.gain));
    t.hits++; t.seen = now; t.left = null;
  }
  private birth(d: Detection, now: number): Track {
    const evidence = d.probs.map(p => Math.log(p + 0.02));
    const t: Track = {
      id: this.next++, quad: d.quad, last: d.quad, first: d.quad, anchor: { x: d.x, y: d.y }, vel: { x: 0, y: 0 }, evidence, probs: soft(evidence.map(e => e * this.opts.gain)),
      score: d.score, vis: d.vis, hits: 1, born: now, seen: now, phase: "new", counted: false, countedAt: 0, manual: null, removed: false,
      conflict: false, left: null, returnedAt: -LONG, bill: isBill(best(d.probs)),
    };
    this.tracks.push(t);
    return t;
  }
  private shift(t: Track, dt: number) {
    const q = this.predict(t, dt); t.quad = q;
    t.anchor = { x: t.anchor.x + t.vel.x * dt, y: t.anchor.y + t.vel.y * dt };
    t.vel = { x: t.vel.x * 0.85, y: t.vel.y * 0.85 };
  }

  private settle(t: Track, now: number) {
    if (t.counted || t.removed) { t.phase = "counted"; return; }
    const sure = this.confidenceOf(t) >= this.opts.confidence && t.score >= 0.55;
    if (t.hits >= this.opts.hits && sure && !this.doubtfulTwin(t, now)) {
      const old = this.previousIdentity(t, now);
      if (old) this.merge(old, t, now);
      else { t.counted = true; t.countedAt = now; t.phase = "counted"; }
    } else t.phase = t.hits >= this.opts.hits + 3 ? "unsure" : "new";
  }
  /** Almost exactly on a counted bill of the same value, and faint: more likely an echo of it than a second bill. */
  private doubtfulTwin(t: Track, now: number) {
    return t.bill && t.score < 0.65 && this.tracks.some(o => o !== t && o.counted && !o.removed && o.bill && now - o.seen <= this.hideAfter
      && this.denomOf(o) === this.denomOf(t) && cornerError(o.quad, t.quad).e < 0.08);
  }
  private lose(t: Track, now: number) {
    if (now - t.seen <= this.hideAfter) return;
    if (t.phase === "gone") return;
    const c = t.anchor, m = Math.min(longSide(t.quad), shortSide(t.quad)) * 0.6, { w, h } = this.frame;
    const outside = c.x < m || c.y < m || c.x > w - m || c.y > h - m;
    if (outside && !t.left) t.left = now - this.panned < 700 ? "panned" : "carried";
    if (t.counted || t.removed) t.phase = outside ? "gone" : "hidden";
  }

  /**
   * A new item has just been recognised. Could it be one we already counted?
   * Only identities that are not in view right now are candidates.
   */
  private previousIdentity(t: Track, now: number): Track | null {
    const d = this.denomOf(t);
    let pick: Track | null = null, cost = Infinity;
    // misread at first and now read properly, without ever moving: one bill, new denomination
    for (const o of this.tracks) if (o !== t && o.counted && !o.removed && o.bill === t.bill && !this.wellRead(o) && now - o.seen > this.hideAfter
      && t.born - o.seen < 400 && cornerError(o.last, t.first).e < 0.06) return o;
    for (const o of this.tracks) {
      if (o === t || !(o.counted || o.removed) || o.bill !== t.bill || this.denomOf(o) !== d) continue;
      // an identity kept alive only by faint leftovers has lost its bill, and this may be it
      if (now - o.seen <= this.hideAfter && !(t.bill && o.score < 0.35 && t.score > 0.6)) continue;
      const near = Math.min(dist(center(o.quad), center(t.quad)), dist(center(o.last), center(t.quad))) / longSide(t.quad);
      if (this.opts.policy === "passing") {
        if (now - o.seen > 1200 || near > 0.5) continue;      // a flicker, not a comeback
      } else if (o.left === "panned" && !this.inFrame(o)) continue; // still out there beyond the edge
      const c = near + (now - o.seen) / 20000;
      if (c < cost) { cost = c; pick = o; }
    }
    return pick;
  }
  private inFrame(t: Track) { const c = center(t.quad); return c.x > 0 && c.y > 0 && c.x < this.frame.w && c.y < this.frame.h; }
  private merge(old: Track, t: Track, now: number) {
    Object.assign(old, { quad: t.quad, last: t.last, anchor: t.anchor, vel: t.vel, evidence: t.evidence, probs: t.probs, score: t.score, vis: t.vis, seen: now, phase: "counted", left: null, returnedAt: now });
    old.hits += t.hits;
    this.tracks.splice(this.tracks.indexOf(t), 1);
  }

  /** Red: two identities claim the same place, or a sliver too covered to read. */
  private findConflicts(now: number) {
    const v = this.tracks.filter(t => !t.removed && t.phase !== "gone" && now - t.seen < this.hideAfter);
    for (const t of v) t.conflict = !t.counted && t.phase === "unsure" && t.bill && t.vis < 0.16;
    for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) {
      const a = v[i], b = v[j];
      if (a.bill !== b.bill || (a.counted && b.counted)) continue;
      const e = a.bill ? cornerError(a.quad, b.quad).e : dist(center(a.quad), center(b.quad)) / longSide(a.quad);
      if (e < (a.bill ? 0.05 : 0.3)) (a.counted ? b : a).conflict = true;
    }
  }

  // ---- the count ----
  inCount(t: Track) { return t.counted && !t.removed; }
  tally(): { cents: number; items: number; per: number[]; manual: number } {
    const per = DENOMS.map(() => 0); let cents = 0, items = 0, manual = 0;
    for (const t of this.tracks) if (this.inCount(t)) { const d = this.denomOf(t); per[d]++; cents += DENOMS[d].cents; items++; if (t.manual !== null) manual++; }
    return { cents, items, per, manual };
  }
  /** Seen for long enough to matter, but not good enough to count. */
  uncertain() { return this.tracks.filter(t => !t.removed && !t.counted && t.phase === "unsure"); }
  inView(now: number) { return this.tracks.filter(t => !t.removed && now - t.seen < this.hideAfter && (t.counted || t.hits > 1)); }

  /** A single photograph. There is no second frame to agree with, so ask more of the first. */
  still(dets: Detection[], now: number, frame: Frame) {
    this.frame = frame; this.last = now;
    const bar = 1 - (1 - this.opts.confidence) * 0.4;
    for (const d of dets) if (d.score >= 0.35) {
      const t = this.birth(d, now);
      t.probs = d.probs.slice(); t.hits = this.opts.hits + 3;
      if (d.score >= 0.5 && this.confidenceOf(t) >= bar) { t.counted = true; t.countedAt = now; t.phase = "counted"; } else t.phase = "unsure";
    }
    this.findConflicts(now);
  }
  /** An item the camera never saw. It has no place in the picture, only in the total. */
  addManual(d: number, now: number) {
    const o = { x: -1e6, y: -1e6 }, probs = DENOMS.map((_, i) => (i === d ? 1 : 0));
    const t = this.birth({ score: 1, probs, x: o.x, y: o.y, quad: [o, { x: o.x + 1, y: o.y }, { x: o.x + 1, y: o.y + 1 }, { x: o.x, y: o.y + 1 }], vis: 0 }, now - 1e6);
    Object.assign(t, { manual: d, counted: true, countedAt: now, phase: "gone", left: "panned" });
  }

  setDenomination(id: number, d: number, now: number) {
    const t = this.tracks.find(t => t.id === id); if (!t) return;
    t.manual = d; t.bill = isBill(d); t.conflict = false; t.removed = false;
    if (!t.counted) { t.counted = true; t.countedAt = now; t.phase = now - t.seen < this.hideAfter ? "counted" : "hidden"; }
  }
  /** Removed items stay tracked, so the camera cannot quietly add them back. */
  setRemoved(id: number, removed: boolean) { const t = this.tracks.find(t => t.id === id); if (t) t.removed = removed; }
}
/** Two readings of one bill: two bills cannot both be mostly visible in the same place. */
function sameSpot(a: Detection, b: Detection) {
  return isBill(best(a.probs)) && isBill(best(b.probs)) && a.vis + b.vis > 1.25 && cornerError(a.quad, b.quad).e < 0.12;
}
function soft(l: number[]) { const m = Math.max(...l), e = l.map(v => Math.exp(v - m)), s = e.reduce((a, b) => a + b, 0); return e.map(v => v / s); }
