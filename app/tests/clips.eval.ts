/** Real network output through the real tracker. CLIPS=<dir> npx vitest run --config tests/eval.config.ts */
import fs from "node:fs";
import { it } from "vitest";
import { Tracker } from "../src/vision/tracker";
import { settleCoinSizes } from "../src/vision/coinsize";
import { DENOMS } from "../src/vision/money";

it("measures finished counts", () => {
  const dir = process.env.CLIPS!, conf = Number(process.env.CONF ?? 0.75), by: Record<string, any> = {};
  for (const d of fs.readdirSync(dir).sort()) {
    if (!fs.existsSync(`${dir}/${d}/dets.json`)) continue;
    const t = JSON.parse(fs.readFileSync(`${dir}/${d}/truth.json`, "utf8")), frames = JSON.parse(fs.readFileSync(`${dir}/${d}/dets.json`, "utf8"));
    const k = new Tracker({ policy: t.kind === "deal" ? "passing" : "together", confidence: conf, gain: Number(process.env.GAIN ?? 0.3) });
    frames.forEach((f: any, i: number) => k.update(settleCoinSizes(f), (i * 1000) / t.fps, t.size ?? { w: 480, h: 640 }));
    const want = DENOMS.map(() => 0); for (const c of t.items) want[c]++;
    const got = k.tally(), cents = want.reduce((a, n, i) => a + n * DENOMS[i].cents, 0);
    const over = got.per.reduce((a, n, i) => a + Math.max(0, n - want[i]), 0), under = got.per.reduce((a, n, i) => a + Math.max(0, want[i] - n), 0);
    const b = (by[t.kind] ??= { clips: 0, exactTotal: 0, exactCount: 0, items: 0, extra: 0, missed: 0, flagged: 0, silentWrong: 0 });
    b.clips++; b.items += t.items.length; b.extra += over; b.missed += under; b.flagged += k.uncertain().length;
    if (got.items === t.items.length) b.exactCount++;
    if (got.cents === cents) b.exactTotal++; else { if (!k.uncertain().length) b.silentWrong++; if (process.env.V) console.log(d, "want", want.join(), "got", got.per.join(), "unsure", k.uncertain().length); }
  }
  console.table(by); if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(by, null, 1));
});
