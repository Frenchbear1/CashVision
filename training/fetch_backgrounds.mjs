// CC0 textures and room panoramas from Poly Haven, used only as scene backgrounds.
// usage: node fetch_backgrounds.mjs <output-dir>
import fs from "node:fs";
const out = process.argv[2] + "/backgrounds"; fs.mkdirSync(out, { recursive: true });
const H = { headers: { "User-Agent": "CashVisionTraining/1.0" } };
const list = async t => Object.entries(await (await fetch("https://api.polyhaven.com/assets?t=" + t, H)).json());
const [tex, hdri] = await Promise.all([list("textures"), list("hdris")]);
const pick = (l, n) => l.sort((a, b) => a[0] < b[0] ? -1 : 1).filter((_, i) => i % Math.max(1, Math.floor(l.length / n)) === 0).slice(0, n);
const indoor = hdri.filter(([, v]) => /indoor|studio/.test((v.categories ?? []).join()));
const jobs = [
  ...pick(tex, 260).map(([n]) => [`t_${n}.jpg`, `https://cdn.polyhaven.com/asset_img/thumbs/${n}.png?width=768&format=jpg`]),
  ...pick(indoor, 90).map(([n]) => [`h_${n}.jpg`, `https://cdn.polyhaven.com/asset_img/primary/${n}.png?width=1400&format=jpg`])];
const t0 = Date.now(); let ok = 0, fail = {};
await Promise.all(Array(6).fill(0).map(async () => { while (jobs.length && Date.now() - t0 < 90000) {
  const [f, u] = jobs.shift(); if (fs.existsSync(`${out}/${f}`)) { ok++; continue; }
  try { const r = await fetch(u, { ...H, signal: AbortSignal.timeout(15000) }); if (!r.ok) { fail[r.status] = (fail[r.status] ?? 0) + 1; continue; } fs.writeFileSync(`${out}/${f}`, Buffer.from(await r.arrayBuffer())); ok++; } catch (e) { fail[e.name] = (fail[e.name] ?? 0) + 1; }
} }));
console.log(ok, "backgrounds", fail, jobs.length, "left");
