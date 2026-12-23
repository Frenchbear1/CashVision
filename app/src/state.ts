import { effect, signal } from "@preact/signals";
import type { Policy } from "./vision/tracker";

export type Mode = "live" | "tap" | "confirm";
export interface Settings {
  mode: Mode; policy: Policy; autoFinish: boolean; overlay: boolean; confidence: number;
  haptics: boolean; sound: boolean; cameraId: string; currency: string;
}
const DEFAULTS: Settings = { mode: "live", policy: "together", autoFinish: false, overlay: true, confidence: 0.75, haptics: true, sound: false, cameraId: "", currency: "USD" };
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private browsing: carry on without saving */ } };

export const settings = signal<Settings>({ ...DEFAULTS, ...read<Partial<Settings>>("cv.settings", {}) });
effect(() => write("cv.settings", settings.value));
export const set = <K extends keyof Settings>(k: K, v: Settings[K]) => (settings.value = { ...settings.value, [k]: v });

export interface SavedCount { id: string; at: number; cents: number; items: number; per: number[]; manual: number; unsure: number; note: string }
export const history = signal<SavedCount[]>(read<SavedCount[]>("cv.history", []));
effect(() => write("cv.history", history.value));

export type Tab = "count" | "history" | "settings";
export const tab = signal<Tab>("count");
