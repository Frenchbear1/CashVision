/**
 * An installed iPhone app draws behind the status bar, yet iOS can report a page height that leaves
 * the status bar out. Everything pinned to the bottom then floats above a dead band.
 * When a strip is missing, --full holds the real screen height and --gap the strip, for things pinned to
 * the bottom. Neither is set otherwise, and the layout simply follows the browser window.
 */
export function fitScreen() {
  const root = document.documentElement, installed = (navigator as any).standalone === true && /iPhone/.test(navigator.userAgent);
  const fit = () => {
    const a = screen.width, b = screen.height, full = innerWidth > innerHeight ? Math.min(a, b) : Math.max(a, b), gap = installed ? full - root.clientHeight : 0;
    if (gap > 0 && gap <= 80) { root.style.setProperty("--gap", `${gap}px`); root.style.setProperty("--full", `${full}px`); }
    else { root.style.removeProperty("--gap"); root.style.removeProperty("--full"); }
  };
  fit();
  if (installed) for (const e of ["resize", "orientationchange", "pageshow"]) addEventListener(e, () => { fit(); setTimeout(fit, 350); });
}
