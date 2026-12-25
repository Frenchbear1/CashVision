import { signal } from "@preact/signals";
import { settings } from "./state";
import { webkit } from "./platform";

export type CameraState = "off" | "starting" | "on" | "denied" | "missing" | "failed";
export const camera = signal<CameraState>("off");
export const torchAvailable = signal(false);
export const torch = signal(false);
export const cameras = signal<{ id: string; label: string }[]>([]);
let stream: MediaStream | null = null;

export async function startCamera(video: HTMLVideoElement) {
  if (camera.value === "on" || camera.value === "starting") return;
  camera.value = "starting";
  if (!navigator.mediaDevices?.getUserMedia) { camera.value = "missing"; return; }
  const id = settings.value.cameraId;
  // every frame is copied, and an iPhone page has little memory to spare; a photo is only read at 720 x 960 anyway
  const size = { width: { ideal: webkit ? 1280 : 1920 }, height: { ideal: webkit ? 960 : 1440 }, frameRate: { ideal: 30 } };
  const ask = (v: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ audio: false, video: v });
  try {
    stream = await ask({ ...size, ...(id ? { deviceId: { exact: id } } : { facingMode: { ideal: "environment" } }) })
      .catch(e => { if (id && e.name === "OverconstrainedError") return ask({ ...size, facingMode: { ideal: "environment" } }); throw e; });
    video.srcObject = stream;
    await video.play();
    const track = stream.getVideoTracks()[0];
    torchAvailable.value = !!(track.getCapabilities?.() as any)?.torch; torch.value = false;
    track.onended = () => stopCamera(video);
    camera.value = "on";
    // the list only feeds Settings, so the picture never waits for it
    void navigator.mediaDevices.enumerateDevices().then(l => { cameras.value = l.filter(d => d.kind === "videoinput").map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` })); }).catch(() => {});
  } catch (e) {
    const n = (e as Error).name;
    stopCamera(video);
    camera.value = n === "NotAllowedError" ? "denied" : n === "NotFoundError" ? "missing" : "failed";
  }
}
export function stopCamera(video: HTMLVideoElement | null) {
  stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null;
  if (video) video.srcObject = null;
  camera.value = "off"; torch.value = false; torchAvailable.value = false;
}
export async function setTorch(on: boolean) {
  try { await stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on } as any] }); torch.value = on; } catch { torchAvailable.value = false; }
}
