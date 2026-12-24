/**
 * An installed iPhone app draws behind the status bar, yet iOS can report a page height that leaves
 * the status bar out. Everything pinned to the bottom then floats above a dead band.
 * Measures the missing strip into --gap; it is 0 everywhere else, and once iOS reports the full height.
 */
export function fitScreen() {
  const root = document.documentElement, installed = (navigator as any).standalone === true && /iPhone/.test(navigator.userAgent);
  const fit = () => {
    const a = screen.width, b = screen.height, full = innerWidth > innerHeight ? Math.min(a, b) : Math.max(a, b), gap = installed ? full - root.clientHeight : 0;
    root.style.setProperty("--gap", `${gap > 0 && gap <= 80 ? gap : 0}px`);
  };
  fit();
  if (installed) for (const e of ["resize", "orientationchange", "pageshow"]) addEventListener(e, () => { fit(); setTimeout(fit, 350); });
}
