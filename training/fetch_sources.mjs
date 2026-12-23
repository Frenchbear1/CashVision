// Downloads the reference scans listed in sources.json from Wikimedia Commons.
// The scans stay out of git: they are inputs to the scene generator, nothing more.
// usage: node fetch_sources.mjs <output-dir>
import fs from "node:fs"; import path from "node:path";
const out = process.argv[2]; if (!out) throw new Error("usage: node fetch_sources.mjs <output-dir>");
const src = JSON.parse(fs.readFileSync(new URL("./sources.json", import.meta.url)));
const UA = { "User-Agent": "CashVisionTraining/1.0" };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, asJson) {
  for (let i = 0; i < 6; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (r.ok) { if (!asJson) return Buffer.from(await r.arrayBuffer()); const j = await r.json(); if (!j.error) return j; }
      else if (r.status === 404) return null;
    } catch { /* retry */ }
    await sleep(1500 * (i + 1));
  }
  return null;
}
const api = (h, p) => get(`https://${h}/w/api.php?format=json&` + new URLSearchParams(p), true);
const jobs = [];
for (const [d, s] of Object.entries(src.bills)) for (const side of ["front", "back"]) for (const t of s[side]) jobs.push({ t, w: 1600, dir: `bills/${d}_${side}` });
for (const [c, l] of Object.entries(src.coins)) for (const t of l) jobs.push({ t, w: 500, dir: `coins/${c}` });
const q = await api("en.wikipedia.org", { action: "query", prop: "images", imlimit: 500, redirects: 1, titles: src.quarter_articles.join("|") });
for (const p of Object.values(q?.query?.pages ?? {})) for (const im of p.images ?? []) {
  const t = im.title.slice(5);
  if (/proof|quarter|uncirculated/i.test(t) && !/\.svg/i.test(t) && !jobs.some(j => j.t === t)) jobs.push({ t, w: 500, dir: "coins/quarter" });
}
const meta = new Map();
for (const w of [1600, 500]) { const js = jobs.filter(j => j.w === w);
  for (let i = 0; i < js.length; i += 40) {
    const j = await api("en.wikipedia.org", { action: "query", prop: "imageinfo", iiprop: "url|size|extmetadata", iiextmetadatafilter: "LicenseShortName|Artist", iiurlwidth: w, titles: js.slice(i, i + 40).map(x => "File:" + x.t).join("|") });
    for (const p of Object.values(j?.query?.pages ?? {})) if (p.imageinfo) meta.set(p.title.slice(5) + w, p.imageinfo[0]);
  } }
const credits = []; let ok = 0; const missing = [];
const queue = [...jobs.entries()];
await Promise.all([0, 1, 2].map(async () => { while (queue.length) {
  const [i, j] = queue.shift(); const m = meta.get(j.t + j.w); if (!m) { missing.push(j.t); continue; }
  const f = path.join(out, j.dir, i + (/\.png$/i.test(j.t) ? ".png" : ".jpg")); fs.mkdirSync(path.dirname(f), { recursive: true });
  if (!fs.existsSync(f)) { const b = await get(m.thumburl || m.url); if (!b) { missing.push(j.t); continue; } fs.writeFileSync(f, b); await sleep(150); }
  ok++; credits.push({ file: j.dir + "/" + path.basename(f), title: j.t, page: m.descriptionurl, license: m.extmetadata?.LicenseShortName?.value ?? "unknown" });
} }));
fs.writeFileSync(path.join(out, "credits.json"), JSON.stringify(credits, null, 1));
console.log(`${ok}/${jobs.length} downloaded`); if (missing.length) console.log("missing:", missing.join(" ; "));
const lic = {}; for (const c of credits) lic[c.license] = (lic[c.license] ?? 0) + 1; console.log(lic);
