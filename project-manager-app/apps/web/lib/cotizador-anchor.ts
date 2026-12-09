const ANCHOR = "#cotizador";
const SETTLE_MS = 2_000;
const MAX_WAIT_MS = 8_000;
const SCROLL_KEYS = new Set([" ", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", "Tab"]);

export function restoreCotizadorAnchor(win: typeof window, doc: Document): () => void {
  if (win.location.hash !== ANCHOR) return () => {};

  let stopped = false;
  let loaded = doc.readyState === "complete";
  let frame: number | undefined;
  let settleTimer: number | undefined;
  let observer: ResizeObserver | undefined;
  let deadline: number | undefined;

  function stop() {
    if (stopped) return;
    stopped = true;
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    if (settleTimer !== undefined) win.clearTimeout(settleTimer);
    if (deadline !== undefined) win.clearTimeout(deadline);
    observer?.disconnect();
    win.removeEventListener("load", onLoad);
    win.removeEventListener("hashchange", stop);
    win.removeEventListener("pointerdown", stop);
    win.removeEventListener("touchmove", stop);
    win.removeEventListener("wheel", stop);
    win.removeEventListener("keydown", onKeyDown);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (SCROLL_KEYS.has(event.key)) stop();
  }

  function settle() {
    if (!loaded) return;
    if (settleTimer !== undefined) win.clearTimeout(settleTimer);
    settleTimer = win.setTimeout(stop, SETTLE_MS);
  }

  function align() {
    if (stopped || win.location.hash !== ANCHOR) return;
    settle();
    if (frame !== undefined) return;
    frame = win.requestAnimationFrame(() => {
      frame = undefined;
      if (stopped || win.location.hash !== ANCHOR) return;
      const target = doc.getElementById("cotizador");
      if (!target) return;
      const margin = parseFloat(win.getComputedStyle(target).scrollMarginTop) || 0;
      if (Math.abs(target.getBoundingClientRect().top - margin) > 2) {
        target.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
      }
    });
  }

  function onLoad() {
    loaded = true;
    align();
  }

  win.addEventListener("hashchange", stop);
  win.addEventListener("pointerdown", stop, { passive: true });
  win.addEventListener("touchmove", stop, { passive: true });
  win.addEventListener("wheel", stop, { passive: true });
  win.addEventListener("keydown", onKeyDown);
  if (!loaded) win.addEventListener("load", onLoad, { once: true });
  if (typeof win.ResizeObserver === "function") {
    observer = new win.ResizeObserver(align);
    observer.observe(doc.body);
  }

  deadline = win.setTimeout(stop, MAX_WAIT_MS);
  void doc.fonts?.ready.then(align, () => {});
  align();
  return stop;
}
