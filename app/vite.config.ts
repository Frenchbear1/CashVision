import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const ORT = "node_modules/onnxruntime-web/dist", RUNTIME = /^ort-wasm-simd-threaded(\.asyncify)?\.(mjs|wasm)$/;
const HEADERS = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };

/** Serve the inference runtime from our own origin, so nothing is fetched from a CDN. */
function runtime(): Plugin {
  const wanted = () => fs.readdirSync(ORT).filter(f => RUNTIME.test(f));
  return {
    name: "ort-runtime",
    configureServer(s) {
      s.middlewares.use((q, r, next) => {
        const f = path.basename((q.url ?? "").split("?")[0]);
        if (!/\/ort\//.test(q.url ?? "") || !RUNTIME.test(f)) return next();
        r.setHeader("Content-Type", f.endsWith("wasm") ? "application/wasm" : "text/javascript");
        for (const [k, v] of Object.entries(HEADERS)) r.setHeader(k, v);
        fs.createReadStream(path.join(ORT, f)).pipe(r);
      });
    },
    generateBundle() { for (const f of wanted()) this.emitFile({ type: "asset", fileName: `ort/${f}`, source: fs.readFileSync(path.join(ORT, f)) }); },
  };
}
/** Fill in the offline file list once the build output is known. */
function offline(): Plugin {
  let out = "dist";
  return {
    name: "offline", apply: "build", configResolved(c) { out = c.build.outDir; },
    closeBundle() {
      // Vite also emits a hashed copy of the 28 MB runtime that nothing requests
      for (const f of fs.readdirSync(path.join(out, "assets"))) if (/^ort-wasm/.test(f)) fs.rmSync(path.join(out, "assets", f));
      const files = (fs.readdirSync(out, { recursive: true }) as string[]).map(f => f.replaceAll("\\", "/")).filter(f => fs.statSync(path.join(out, f)).isFile() && !/sw\.js$|\.map$/.test(f));
      const p = path.join(out, "sw.js");
      fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace("__BUILD__", Date.now().toString(36)).replace("/*__FILES__*/[]", JSON.stringify(["./", ...files])));
    },
  };
}
export default defineConfig({
  base: "./",
  plugins: [runtime(), offline()],
  esbuild: { jsx: "automatic", jsxImportSource: "preact" },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  server: { headers: HEADERS }, preview: { headers: HEADERS },
  build: { target: "es2022" },
} as Parameters<typeof defineConfig>[0]);
