import { expect, it } from "vitest";
import { best, type Detection } from "../src/vision/decode";
import { settleCoinSizes } from "../src/vision/coinsize";
import { DENOMS } from "../src/vision/money";
import { rng } from "./sim";

it("uses relative size to settle coins the network cannot read, on a tilted floor", () => {
  let before = 0, after = 0, n = 0;
  for (let s = 0; s < 30; s++) {
    const r = rng(s), truth: number[] = [], dets: Detection[] = [];
    for (let i = 0; i < 24; i++) {
      const d = 6 + Math.floor(r() * 4), x = r() * 480, y = r() * 640, L = DENOMS[d].mm * (1.6 + 0.9 * (y / 640)) * (1 + (r() - 0.5) * 0.05);
      const w = d === 6 ? [0.8, 0.05, 0.1, 0.05] : [0.02, 0.2 + r() * 0.3, 0.2 + r() * 0.3, 0.2 + r() * 0.3]; if (d !== 6) w[d - 6] += 0.12;
      const t = w.reduce((a, b) => a + b, 0), h = L / 2;
      dets.push({ score: 0.9, probs: [0, 0, 0, 0, 0, 0, ...w.map(v => v / t)], x, y, vis: 1, quad: [{ x: x - h, y: y - h }, { x: x + h, y: y - h }, { x: x + h, y: y + h }, { x: x - h, y: y + h }] });
      truth.push(d);
    }
    const out = settleCoinSizes(dets);
    dets.forEach((d, i) => { n++; if (best(d.probs) === truth[i]) before++; if (best(out[i].probs) === truth[i]) after++; });
  }
  console.log(`coin accuracy with a weak classifier: ${((before / n) * 100).toFixed(1)}% -> ${((after / n) * 100).toFixed(1)}%`);
  expect(after / n).toBeGreaterThan(0.95);
});
