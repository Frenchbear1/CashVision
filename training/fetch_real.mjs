// Downloads the openly licensed photos listed in real_photos.json. usage: node fetch_real.mjs <output-dir>
import fs from "node:fs";
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
for (const p of JSON.parse(fs.readFileSync(new URL("./real_photos.json", import.meta.url)))) {
  for (let i = 0; i < 4; i++) { try { const r = await fetch(p.url, { signal: AbortSignal.timeout(20000) }); if (r.ok) { fs.writeFileSync(`${out}/${p.id}.jpg`, Buffer.from(await r.arrayBuffer())); break; } } catch { /* retry */ } await new Promise(r => setTimeout(r, 2000)); }
}
console.log(fs.readdirSync(out).length, "photos");
