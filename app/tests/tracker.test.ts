import { describe, expect, it } from "vitest";
import { Tracker, type Policy } from "../src/vision/tracker";
import { FRAME, rng, see, type Item } from "./sim";

function run(items: Item[], frames: number, step: (f: number, items: Item[]) => void, policy: Policy = "together", seed = 1, fps = 15) {
  const t = new Tracker({ policy }), r = rng(seed);
  for (let f = 0; f < frames; f++) { step(f, items); t.update(see(items, r), f * (1000 / fps), FRAME); }
  return t;
}
const fan = (ds: number[]): Item[] => ds.map((d, k) => ({ d, x: 150 + k * 28, y: 300 + Math.abs(k - ds.length / 2) * 8, a: -2 + k * 0.17, L: 300, vis: k === ds.length - 1 ? 1 : 0.25 }));

describe("identity", () => {
  it("counts a still fan once, however many frames it is seen", () => {
    for (let s = 0; s < 10; s++) {
      const t = run(fan([3, 3, 5, 0, 0, 1, 3]), 120, () => {}, "together", s);
      expect(t.tally()).toMatchObject({ items: 7, cents: 3 * 2000 + 10000 + 200 + 500 });
    }
  });
  it("keeps identities while the whole hand moves and rotates", () => {
    const t = run(fan([3, 3, 3, 1, 2]), 150, (f, it) => it.forEach(i => { i.x += Math.sin(f / 9) * 6; i.y += Math.cos(f / 11) * 5; i.a += 0.01; }), "together", 3);
    expect(t.tally().items).toBe(5);
    expect(t.tracks.filter(x => x.counted).map(x => x.id).length).toBe(5);
  });
  it("does not recount a bill that was covered and came back elsewhere", () => {
    const items: Item[] = [{ d: 3, x: 120, y: 200, a: 0, L: 200 }, { d: 3, x: 340, y: 200, a: 0, L: 200 }, { d: 5, x: 240, y: 450, a: 0.4, L: 200 }];
    const t = run(items, 160, (f, it) => { it[0].hide = f > 40 && f < 90; if (f === 60) { it[0].x = 130; it[0].y = 540; } }, "together", 5);
    expect(t.tally()).toMatchObject({ items: 3, cents: 14000 });
  });
  it("survives two identical bills crossing", () => {
    const items: Item[] = [{ d: 3, x: 80, y: 250, a: 0.1, L: 180 }, { d: 3, x: 400, y: 330, a: -0.1, L: 180 }];
    const t = run(items, 90, (_, it) => { it[0].x += 3.5; it[1].x -= 3.5; }, "together", 2);
    expect(t.tally().items).toBe(2);
  });
  it("handles a shuffle where bills are hidden at random", () => {
    for (let s = 0; s < 10; s++) {
      const r = rng(900 + s), items = fan([0, 3, 3, 5, 1, 0]);
      const t = run(items, 260, (f, it) => { if (f > 40) for (const i of it) { i.x += (r() - 0.5) * 12; i.y += (r() - 0.5) * 12; i.a += (r() - 0.5) * 0.08; if (f % 25 === 0) i.hide = r() < 0.35; if (f > 230) i.hide = false; } }, "together", s);
      expect(t.tally().items).toBe(6);
    }
  });
  it("in deal mode counts identical bills shown one after another", () => {
    const items: Item[] = [{ d: 3, x: -100, y: 300, a: 0, L: 300 }];
    const t = run(items, 5 * 24, (f, it) => { const k = f % 24; it[0].x = k < 6 ? -100 + k * 57 : k < 17 ? 240 : 240 + (k - 16) * 70; it[0].hide = k > 21; }, "passing", 4);
    expect(t.tally()).toMatchObject({ items: 5, cents: 10000 });
  });
});

describe("coins on a floor", () => {
  const floor = (n: number, seed: number, wide = 1): Item[] => {
    const r = rng(seed), out: Item[] = [];
    while (out.length < n) { const c = { d: 6 + Math.floor(r() * 4), x: 30 + r() * 420 * wide, y: 30 + r() * 580, a: 0, L: 34 }; if (out.every(o => Math.hypot(o.x - c.x, o.y - c.y) > 40)) out.push(c); }
    return out;
  };
  it("counts forty coins", () => { expect(run(floor(40, 7), 60, () => {}).tally().items).toBe(40); });
  it("counts coins wider than the frame by sweeping there and back, without repeats", () => {
    const items = floor(70, 8, 2.4), t = run(items, 340, (f, it) => { const v = f < 20 ? 0 : f < 170 ? -4.2 : f < 185 ? 0 : f < 330 ? 4.2 : 0; it.forEach(i => (i.x += v)); }, "together", 6);
    expect(t.tally().items).toBe(70);
  });
});

describe("one bill, one count", () => {
  const exact = { miss: 0, jitter: 0.005, confuse: 0 }, bill = (d: number, x: number, vis = 1): Item => ({ d, x, y: 300, a: 0, L: 250, vis });
  it("counts a bill once when the detector reports it twice in the same place", () => {
    const t = new Tracker(), r = rng(2);
    for (let f = 0; f < 40; f++) t.update(see([bill(3, 240, 0.95), bill(3, 252, 0.9)], r, exact), f * 66, FRAME);
    expect(t.tally()).toMatchObject({ items: 1, cents: 2000 });
  });
  it("remembers a counted value while only a misleading sliver shows, and does not count the bill again", () => {
    const t = new Tracker(), r = rng(2);
    for (let f = 0; f < 90; f++) {
      const covered = f >= 25 && f < 60, dets = see([bill(3, 240)], r, exact);
      t.update(covered ? dets.map(d => ({ ...d, score: 0.3, vis: 0.1, probs: d.probs.map((_, i) => (i === 5 ? 0.5 : i === 3 ? 0.3 : 0.025)) })) : dets, f * 66, FRAME);
      if (f > 20) expect(t.tally()).toMatchObject({ items: 1, cents: 2000 });
    }
  });
  it("still counts two equal bills that sit close together", () => {
    const t = new Tracker(), r = rng(2);
    for (let f = 0; f < 40; f++) t.update(see([bill(3, 200, 0.2), bill(3, 240)], r, exact), f * 66, FRAME);
    expect(t.tally()).toMatchObject({ items: 2, cents: 4000 });
  });
});

describe("trust", () => {
  it("does not count something it cannot read", () => {
    const t = new Tracker(), r = rng(3);
    for (let f = 0; f < 40; f++) t.update(see([{ d: 3, x: 240, y: 300, a: 0, L: 200 }], r, { miss: 0, jitter: 0.01, confuse: 0 }).map(d => ({ ...d, probs: [0.2, 0.2, 0.15, 0.25, 0.1, 0.1, 0, 0, 0, 0] })), f * 66, FRAME);
    expect(t.tally().items).toBe(0);
    expect(t.uncertain().length).toBe(1);
  });
  it("respects manual corrections and removals while the bill stays in view", () => {
    const t = new Tracker(), r = rng(3), items: Item[] = [{ d: 3, x: 240, y: 200, a: 0, L: 200 }, { d: 0, x: 240, y: 450, a: 0, L: 200 }];
    for (let f = 0; f < 60; f++) {
      t.update(see(items, r), f * 66, FRAME);
      if (f === 20) { t.setDenomination(t.tracks.find(x => t.denomOf(x) === 3)!.id, 5, f * 66); t.setRemoved(t.tracks.find(x => t.denomOf(x) === 0)!.id, true); }
    }
    expect(t.tally()).toMatchObject({ items: 1, cents: 10000, manual: 1 });
  });
  it("a one-frame ghost never becomes money", () => {
    const t = new Tracker(), r = rng(1);
    t.update(see([{ d: 5, x: 200, y: 200, a: 0, L: 200 }], r, { miss: 0, jitter: 0, confuse: 0 }), 0, FRAME);
    for (let f = 1; f < 40; f++) t.update([], f * 66, FRAME);
    expect(t.tracks.length).toBe(0);
  });
});

it("corrects itself when a first misreading becomes clear", () => {
  const t = new Tracker(), r = rng(5);
  for (let f = 0; f < 60; f++) t.update(see([{ d: f < 5 ? 1 : 3, x: 240, y: 300, a: 0, L: 250 }], r, { miss: 0, jitter: 0.01, confuse: 0 }), f * 66, FRAME);
  expect(t.tally()).toMatchObject({ items: 1, cents: 2000 });
});

/** Not a pass/fail case: prints how often a long random shuffle ends with the right total. */
it("reports accuracy over many random shuffles", () => {
  let ok = 0, over = 0, under = 0; const N = 150;
  for (let s = 0; s < N; s++) {
    const r = rng(5000 + s), n = 3 + Math.floor(r() * 7), items = fan(Array.from({ length: n }, () => Math.floor(r() * 6)));
    const t = run(items, 200, (f, it) => { if (f > 25) for (const i of it) { i.x += (r() - 0.5) * 14; i.y += (r() - 0.5) * 14; i.a += (r() - 0.5) * 0.1; if (f % 20 === 0) i.hide = r() < 0.35; if (f > 180) i.hide = false; } }, "together", s);
    const g = t.tally().items; g === n ? ok++ : g > n ? over++ : under++;
  }
  console.log(`shuffles: ${ok}/${N} exact, ${over} over, ${under} under`);
  expect(ok / N).toBeGreaterThan(0.93);
}, 60000);
