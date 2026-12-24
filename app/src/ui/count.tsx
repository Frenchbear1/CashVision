import { signal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { camera, setTorch, startCamera, stopCamera, torch, torchAvailable } from "../camera";
import { unlockSound } from "../feedback";
import { addByHand, begin, busy, capture, correct, discard, finish, frozen, hint, inView, latency, pause, remove, save, stage, tally, tick, tracker, unsure } from "../session";
import { settings } from "../state";
import { detector, modelError, modelState, preview } from "../vision/detector";
import { BILL_COUNT, DENOMS, isBill, money } from "../vision/money";
import type { Track } from "../vision/tracker";
import { Icon } from "./icons";
import { COLORS, startOverlay } from "./overlay";
import { Sheet } from "./sheet";

const editing = signal<number | null>(null), listing = signal(false), adding = signal(false);
export const toast = signal<{ text: string } | null>(null);
let toastTimer = 0;
const say = (text: string) => { toast.value = { text }; clearTimeout(toastTimer); toastTimer = window.setTimeout(() => (toast.value = null), 2600); };

export const describe = (per: number[]) => {
  const b = per.slice(0, BILL_COUNT).reduce((a, v) => a + v, 0), c = per.slice(BILL_COUNT).reduce((a, v) => a + v, 0);
  const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return b && c ? `${s(b, "bill")}, ${s(c, "coin")}` : c ? s(c, "coin") : s(b, "bill");
};

export function Count() {
  const video = useRef<HTMLVideoElement>(null), canvas = useRef<HTMLCanvasElement>(null), still = useRef<HTMLImageElement>(null), file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const stop = startOverlay(canvas.current!, () => {
      const i = still.current, v = video.current!;
      if (frozen.value) return i?.naturalWidth ? { w: i.naturalWidth, h: i.naturalHeight } : null;
      return v.videoWidth ? { w: v.videoWidth, h: v.videoHeight } : null;
    }, t => (editing.value = t.id));
    let lock: WakeLockSentinel | null = null;
    const vis = async () => { if (!document.hidden && stage.value === "scanning") lock = await navigator.wakeLock?.request("screen").catch(() => null) ?? null; };
    document.addEventListener("visibilitychange", vis);
    const un = stage.subscribe(s => { if (s === "scanning") void vis(); else { void lock?.release(); lock = null; } });
    return () => { stop(); un(); document.removeEventListener("visibilitychange", vis); stopCamera(video.current); if (stage.value === "scanning") tracker.tracks.length ? pause() : discard(); };
  }, []);

  const st = stage.value, t = tally.value, tap = settings.value.mode === "tap";
  const start = async () => {
    unlockSound(); if (frozen.value) discard();
    if (modelState.value === "failed") detector.retry();
    if (camera.value !== "on") await startCamera(video.current!);
    if ((camera.value as string) === "on") begin(video.current!);
  };
  // turning the camera off keeps whatever has been counted so far
  const cameraOff = () => { if (st === "scanning") !tap && tracker.tracks.length ? pause() : discard(); stopCamera(video.current); };
  const shoot = async () => { const v = video.current!; pause(); await capture(v, true).catch(() => { say("That scan failed. Try again."); discard(); }); };
  const done = () => {
    if (settings.value.mode === "live" && !unsure.value.length && !frozen.value) { finish(); const c = save(); say(`Saved ${money(c.cents)}`); stopCamera(video.current); }
    else { finish(); if (!frozen.value) listing.value = true; }
  };
  const store = () => { const c = save(); listing.value = false; say(`Saved ${money(c.cents)}`); stopCamera(video.current); };
  const pick = async (e: Event) => {
    const el = e.target as HTMLInputElement, f = el.files?.[0]; el.value = ""; if (!f) return;
    if (modelState.value !== "ready") { say(preview ? "Counting is not ready yet." : "Still getting ready. Try again in a moment."); return; }
    stopCamera(video.current); await capture(f, true).catch(() => { say("That photo could not be read."); discard(); });
  };

  const status = preview ? "Preview" : modelState.value === "failed" ? "Can't start" : modelState.value !== "ready" ? "Getting ready" : busy.value ? "Scanning" : st === "scanning" ? (tap ? "Ready to scan" : "Counting") : st === "paused" ? "Paused" : st === "review" ? "Check the count" : "Ready";
  return (
    <main class="count">
      <header class="top">
        <h1 class="brand">CashVision{!preview && <small>Early version</small>}</h1>
        <p class={`status ${st === "scanning" && !tap ? "live" : ""}`} role="status">{status}</p>
      </header>

      <section class="view" aria-label="Camera">
        <video ref={video} playsInline muted class={camera.value === "on" && !frozen.value ? "" : "off"} />
        {frozen.value && <img ref={still} src={frozen.value} alt="Scanned photo" />}
        <canvas ref={canvas} />
        {camera.value !== "on" && !frozen.value && <Welcome />}
        {camera.value === "on" && !busy.value && <button class="float cam-off" aria-label="Turn off camera" onClick={cameraOff}><Icon n="cameraOff" s={22} />Turn off</button>}
        {camera.value === "on" && torchAvailable.value && <button class={`icon float torch ${torch.value ? "on" : ""}`} aria-pressed={torch.value} aria-label="Light" onClick={() => setTorch(!torch.value)}><Icon n="torch" /></button>}
        {hint.value && !preview && st === "scanning" && <p class="hint">{hint.value}</p>}
        {preview && st === "scanning" && <p class="hint">Preview: counting is not ready yet</p>}
        {busy.value && <p class="hint">Looking closely</p>}
        {st === "scanning" && !tap && latency.value > 450 && !hint.value && <p class="hint">Move slowly, this phone needs a moment</p>}
      </section>

      <section class="panel">
        <button class="total" onClick={() => st !== "idle" && (listing.value = true)} aria-label={`Total ${money(t.cents)}, ${describe(t.per)}. Show every item`}>
          <Amount cents={t.cents} />
          <span class="sub">{describe(t.per)}{st === "scanning" && !tap && <em> · {inView.value} in view</em>}</span>
        </button>
        {unsure.value.length > 0 && <button class="review" onClick={() => (listing.value = true)}><i />{unsure.value.length} not counted yet<b>Review</b></button>}
        <Breakdown per={t.per} />
        <div class="controls">
          {st === "idle" && <>
            <button class="side" onClick={() => file.current!.click()}><Icon n="photo" />Photo</button>
            <button class="main" disabled={camera.value === "starting"} onClick={start}>{tap ? "Open camera" : "Start counting"}</button>
          </>}
          {st === "scanning" && tap && <><button class="side" onClick={() => { discard(); stopCamera(video.current); }}><Icon n="close" />Cancel</button><button class="main" disabled={busy.value || modelState.value !== "ready"} onClick={shoot}>Scan</button></>}
          {(st === "paused" || (st === "scanning" && !tap)) && <>
            <button class="side" onClick={() => { discard(); if (camera.value === "on") begin(video.current!); }}><Icon n="undo" />Restart</button>
            <button class="main quiet" onClick={() => (st === "paused" ? start() : pause())}>{st === "paused" ? "Resume" : "Pause"}</button>
            <button class="main" disabled={!t.items && !unsure.value.length} onClick={done}>Finish</button>
          </>}
          {st === "review" && <>
            <button class="side" onClick={() => { const photo = !!frozen.value; discard(); if (camera.value === "on" && photo) begin(video.current!); }}><Icon n="undo" />Redo</button>
            <button class="main quiet" onClick={() => (listing.value = true)}>Edit</button>
            <button class="main" disabled={!t.items} onClick={store}>Save</button>
          </>}
        </div>
      </section>
      <input ref={file} type="file" accept="image/*" hidden onChange={pick} />
      {listing.value && editing.value === null && <Items onSave={st === "review" ? store : undefined} />}
      {adding.value && <Sheet title="Add by hand" onClose={() => (adding.value = false)}><Picker onPick={d => { addByHand(d); adding.value = false; }} /></Sheet>}
      {editing.value !== null && <Editor id={editing.value} />}
      {toast.value && <p class="toast" role="status">{toast.value.text}</p>}
    </main>
  );
}

function Welcome() {
  const c = camera.value, m = modelState.value;
  const text = preview && (c === "off" || c === "starting") ? ["Counting is not ready yet", "The money recognizer is still being trained. You can open the camera and look around, but it will not count anything."]
    : m === "failed" ? ["The counter could not start", modelError.value.includes("download") ? "Check your connection, then tap Start counting." : "Reload the page, or try a newer phone or browser."]
    : c === "denied" ? ["The camera is blocked", "Allow camera access for this site in your browser settings, then tap Start counting."]
    : c === "missing" ? ["No camera found", "You can still count from a photo."]
    : stage.value === "paused" && c !== "failed" ? ["Paused", "Your count is kept. Tap Resume to carry on."]
    : stage.value === "review" ? ["Camera is off", "Your count is kept. Save it or keep editing."]
    : c === "failed" ? ["The camera did not start", "Close other apps that use it, then try again."]
    : ["Fan it, spread it, pour it out", settings.value.mode === "tap" ? "Get everything in the picture, then scan once." : "Bills in your hand or coins on the floor. Keep moving until every one has a green outline. It still makes mistakes, so check the total."];
  return (
    <div class="welcome">
      <svg viewBox="0 0 220 130" aria-hidden="true">{[-34, -17, 0, 17, 34].map((a, i) => <g transform={`rotate(${a} 110 190)`}><rect x="82" y={42 + Math.abs(a) * 0.1} width="56" height="124" rx="5" class={i === 4 ? "u" : ""} /></g>)}</svg>
      <h2>{text[0]}</h2><p>{text[1]}</p>
    </div>
  );
}
function Amount({ cents }: { cents: number }) {
  const [d, c] = money(cents).split(".");
  return <span class="amount" key={cents} aria-hidden="true">{d}<small>.{c}</small></span>;
}
export function Breakdown({ per }: { per: number[] }) {
  const coins = per.slice(BILL_COUNT).some(v => v);
  const row = (from: number, to: number) => <ul>{DENOMS.slice(from, to).map((d, i) => { const n = per[from + i]; return <li class={n ? "" : "zero"} aria-label={`${n} ${n === 1 ? d.name : d.plural}`}><span>{d.label}</span><b>{n}</b></li>; })}</ul>;
  return <div class="breakdown">{row(0, BILL_COUNT)}{coins && row(BILL_COUNT, DENOMS.length)}</div>;
}
const LOOK_TEXT = { confirmed: "Counted", tracked: "Counted, out of view", uncertain: "Not sure", conflict: "Overlapping" };
function Items({ onSave }: { onSave?: () => void }) {
  tick.value;
  const all = tracker.tracks.filter(t => t.counted || t.removed || t.phase === "unsure"), wait = all.filter(t => !t.counted && !t.removed);
  const group = (l: Track[]) => l.map(t => <Row t={t} />);
  const rest = all.filter(t => t.counted || t.removed).sort((a, b) => DENOMS[tracker.denomOf(b)].cents - DENOMS[tracker.denomOf(a)].cents);
  return (
    <Sheet title={money(tally.value.cents)} onClose={() => (listing.value = false)}>
      <div class="scroll">
        {wait.length > 0 && <><h3>Not in the total yet</h3><p class="note">Tap the right value to count each one.</p>{wait.map(t => <Unsure t={t} />)}</>}
        {rest.length > 0 && <><h3>Counted</h3><div class="rows">{group(rest)}</div></>}
        {!all.length && <p class="note">Nothing counted yet.</p>}
      </div>
      <div class="controls"><button class="main quiet" onClick={() => (adding.value = true)}>Add by hand</button>{onSave && <button class="main" disabled={!tally.value.items} onClick={onSave}>Save</button>}</div>
    </Sheet>
  );
}
function Row({ t }: { t: Track }) {
  const d = DENOMS[tracker.denomOf(t)], seen = t.probs[tracker.denomOf(t)];
  return (
    <div class={`row ${t.removed ? "gone" : ""}`}>
      <button class="grow" disabled={t.removed} onClick={() => (editing.value = t.id)}><b>{d.label}</b><span>{t.removed ? "Removed" : t.manual !== null ? "Set by you" : `Camera, ${Math.round(seen * 100)}% sure`}</span></button>
      {t.removed ? <button class="text" onClick={() => remove(t, false)}>Put back</button> : <button class="icon" aria-label={`Remove ${d.name}`} onClick={() => remove(t)}><Icon n="trash" s={20} /></button>}
    </div>
  );
}
function Unsure({ t }: { t: Track }) {
  const top = DENOMS.map((_, i) => i).filter(i => isBill(i) === t.bill).sort((a, b) => t.probs[b] - t.probs[a]).slice(0, 3);
  return (
    <div class="unsure"><span class="tag" style={{ color: COLORS[t.conflict ? "conflict" : "uncertain"] }}>{t.bill ? "Bill" : "Coin"} {t.id}</span>
      {top.map(d => <button onClick={() => correct(t, d)}>{DENOMS[d].label}</button>)}
      <button aria-label="Another value" onClick={() => (editing.value = t.id)}>Other</button>
      <button class="icon" aria-label="Not money, ignore" onClick={() => remove(t)}><Icon n="close" s={18} /></button></div>
  );
}
function Picker({ onPick, on }: { onPick: (d: number) => void; on?: number }) {
  return <div class="picker">{DENOMS.map((d, i) => <button class={i === on ? "on" : ""} aria-pressed={i === on} onClick={() => onPick(i)}>{d.label}</button>)}</div>;
}
function Editor({ id }: { id: number }) {
  tick.value;
  const t = tracker.tracks.find(t => t.id === id), close = () => (editing.value = null);
  if (!t) { queueMicrotask(close); return null; }
  return (
    <Sheet title={`${t.bill ? "Bill" : "Coin"} ${t.id}`} onClose={close}>
      <p class="note">{t.manual !== null ? "Set by you" : `${LOOK_TEXT[tracker.look(t, 0)]}. The camera reads ${DENOMS[tracker.denomOf(t)].label}, ${Math.round(tracker.confidenceOf(t) * 100)}% sure.`}</p>
      <Picker on={t.counted ? tracker.denomOf(t) : undefined} onPick={d => { correct(t, d); close(); }} />
      <div class="controls"><button class="main quiet" onClick={() => { remove(t); close(); }}>Remove from count</button></div>
    </Sheet>
  );
}
