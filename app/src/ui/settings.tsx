import type { ComponentChildren } from "preact";
import { cameras } from "../camera";
import { latency } from "../session";
import { set, settings, type Mode, type Settings } from "../state";
import { backend, modelState } from "../vision/detector";
import { CURRENCIES } from "../vision/money";
import { COLORS } from "./overlay";
import { unlockSound } from "../feedback";

function Choice<T extends string>({ name, value, options, onPick }: { name: string; value: T; options: { v: T; t: string; d: string }[]; onPick: (v: T) => void }) {
  return <fieldset class="choice"><legend>{name}</legend>{options.map(o => <label class={o.v === value ? "on" : ""}><input type="radio" name={name} checked={o.v === value} onChange={() => onPick(o.v)} /><span><b>{o.t}</b><small>{o.d}</small></span></label>)}</fieldset>;
}
const Toggle = ({ k, t, d }: { k: { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]; t: string; d?: ComponentChildren }) => (
  <label class="toggle"><span><b>{t}</b>{d && <small>{d}</small>}</span><input type="checkbox" role="switch" checked={settings.value[k]} onChange={e => { set(k, (e.target as HTMLInputElement).checked); if (k === "sound") unlockSound(); }} /></label>
);
export function SettingsPage() {
  const s = settings.value;
  return (
    <main class="page"><h1>Settings</h1>
      <Choice<Mode> name="How to count" value={s.mode} onPick={v => set("mode", v)} options={[
        { v: "live", t: "Continuous", d: "Counts while you move. Finish saves the total." },
        { v: "confirm", t: "Scan and confirm", d: "Counts while you move, then shows every item before saving." },
        { v: "tap", t: "Tap to scan", d: "One close look at a still picture. Best for a floor full of coins." }]} />
      {s.mode !== "tap" && <Choice name="When a bill leaves the picture" value={s.policy} onPick={v => set("policy", v)} options={[
        { v: "together", t: "It may come back", d: "For a fan or a spread. The same bill is never counted twice." },
        { v: "passing", t: "It is done", d: "For dealing bills past the camera one by one, each shown once." }]} />}
      <section class="group"><h2>Counting</h2>
        {s.mode !== "tap" && <Toggle k="autoFinish" t="Finish by itself" d="Stops when nothing new appears for a few seconds." />}
        <label class="slider"><span><b>How sure it must be</b><output>{Math.round(s.confidence * 100)}%</output></span>
          <input type="range" min="0.5" max="0.95" step="0.05" value={s.confidence} onInput={e => set("confidence", +(e.target as HTMLInputElement).value)} />
          <small>Higher asks you about more items. Lower counts more on its own.</small></label></section>
      <section class="group"><h2>Camera</h2>
        <Toggle k="overlay" t="Outlines" d={<span class="legend">{([["confirmed", "Counted"], ["tracked", "Recognized again"], ["uncertain", "Not sure"], ["conflict", "Overlapping"]] as const).map(([k, t]) => <span><i style={{ background: COLORS[k] }} />{t}</span>)}</span>} />
        {cameras.value.length > 1 && <label class="pick"><b>Lens</b><select value={s.cameraId} onChange={e => set("cameraId", (e.target as HTMLSelectElement).value)}><option value="">Automatic</option>{cameras.value.map(c => <option value={c.id}>{c.label}</option>)}</select></label>}
        <p class="note">The light button appears on the camera when your phone supports it.</p></section>
      <section class="group"><h2>Feedback</h2>
        {"vibrate" in navigator && <Toggle k="haptics" t="Vibration" />}
        <Toggle k="sound" t="Sound" d="A soft tick for each item counted." /></section>
      <section class="group"><h2>Currency</h2><label class="pick"><b>Currency</b><select value={s.currency} onChange={e => set("currency", (e.target as HTMLSelectElement).value)}>{CURRENCIES.map(c => <option value={c.code}>{c.name}</option>)}</select></label></section>
      <p class="note foot">Pictures are processed on this device and never leave it. CashVision does not check whether money is genuine. This is an early version: always check the total yourself.{modelState.value === "ready" && ` Running on ${backend.value === "webgpu" ? "the graphics chip" : "the processor"}${latency.value ? `, ${Math.round(latency.value)} ms a look` : ""}.`}</p>
    </main>
  );
}
