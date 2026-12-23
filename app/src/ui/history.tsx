import { signal } from "@preact/signals";
import { history, tab, type SavedCount } from "../state";
import { DENOMS, money } from "../vision/money";
import { Breakdown, describe } from "./count";
import { Sheet } from "./sheet";
const open = signal<string | null>(null), undo = signal<{ item: SavedCount; at: number } | null>(null);
const day = (t: number) => { const d = new Date(t), n = new Date(), y = new Date(n); y.setDate(n.getDate() - 1); return d.toDateString() === n.toDateString() ? "Today" : d.toDateString() === y.toDateString() ? "Yesterday" : d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: d.getFullYear() === n.getFullYear() ? undefined : "numeric" }); };
const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const asText = (c: SavedCount) => [`${money(c.cents)} (${describe(c.per)})`, ...DENOMS.map((d, i) => (c.per[i] ? `${d.label} × ${c.per[i]} = ${money(c.per[i] * d.cents)}` : "")).filter(Boolean), new Date(c.at).toLocaleString()].join("\n");
export function History() {
  const groups = new Map<string, SavedCount[]>();
  for (const c of history.value) { const k = day(c.at); groups.set(k, [...(groups.get(k) ?? []), c]); }
  const cur = history.value.find(c => c.id === open.value);
  const drop = (c: SavedCount) => { undo.value = { item: c, at: history.value.indexOf(c) }; history.value = history.value.filter(x => x !== c); open.value = null; setTimeout(() => { if (undo.value?.item === c) undo.value = null; }, 6000); };
  return (
    <main class="page"><h1>History</h1>
      {!history.value.length && <div class="blank"><p>Counts you save are kept here, on this phone only.</p><button class="main" onClick={() => (tab.value = "count")}>Count some cash</button></div>}
      {[...groups].map(([k, l]) => <section><h2>{k}</h2><div class="rows">{l.map(c => <button class="row entry" onClick={() => (open.value = c.id)}><b>{money(c.cents)}</b><span>{c.note || describe(c.per)}</span><time>{time(c.at)}</time></button>)}</div></section>)}
      {cur && <Sheet title={money(cur.cents)} onClose={() => (open.value = null)}>
        <p class="note">{day(cur.at)}, {time(cur.at)}. {describe(cur.per)}{cur.manual ? `, ${cur.manual} set by hand` : ""}{cur.unsure ? `, ${cur.unsure} left out as unsure` : ""}.</p>
        <Breakdown per={cur.per} />
        <label class="field">Note<input value={cur.note} maxLength={60} placeholder="Register 2, tips, rent" onInput={e => { const note = (e.target as HTMLInputElement).value; history.value = history.value.map(c => (c.id === cur.id ? { ...c, note } : c)); }} /></label>
        <div class="controls"><button class="main quiet" onClick={() => drop(cur)}>Delete</button><button class="main" onClick={() => { const text = asText(cur); if (navigator.share) void navigator.share({ text }).catch(() => {}); else void navigator.clipboard.writeText(text); }}>{"share" in navigator ? "Share" : "Copy"}</button></div>
      </Sheet>}
      {undo.value && <p class="toast" role="status">Deleted <button class="text" onClick={() => { const u = undo.value!; const h = [...history.value]; h.splice(u.at, 0, u.item); history.value = h; undo.value = null; }}>Undo</button></p>}
    </main>
  );
}
