import assert from "node:assert/strict";
import test from "node:test";
import { restoreCotizadorAnchor } from "../../apps/web/lib/cotizador-anchor.ts";

function fixture(hash: string, readyState: DocumentReadyState = "loading") {
  const calls: ScrollIntoViewOptions[] = [];
  const frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, { callback: () => void; lead: number }>();
  let id = 0;
  let resize: (() => void) | undefined;
  let disconnected = 0;
  let top = 97;
  const win = Object.assign(new EventTarget(), {
    location: { hash },
    requestAnimationFrame(cb: FrameRequestCallback) {
      frames.set(++id, cb);
      return id;
    },
    cancelAnimationFrame: (key: number) => frames.delete(key),
    setTimeout(callback: () => void, lead: number) {
      timers.set(++id, { callback, lead });
      return id;
    },
    clearTimeout: (key: number) => timers.delete(key),
    getComputedStyle: () => ({ scrollMarginTop: "65px" }),
    ResizeObserver: class {
      constructor(callback: () => void) { resize = callback; }
      observe() {}
      disconnect() { resize = undefined; disconnected++; }
    },
  });
  const doc = {
    readyState,
    body: {},
    getElementById(key: string) {
      assert.equal(key, "cotizador");
      return {
        getBoundingClientRect: () => ({ top }),
        scrollIntoView(options: ScrollIntoViewOptions) {
          calls.push(options);
          top = 65;
        },
      };
    },
  };
  const cleanup = restoreCotizadorAnchor(win as unknown as typeof window, doc as unknown as Document);
  return {
    calls, win, frames, timers, cleanup,
    resize(newTop: number) { top = newTop; resize?.(); },
    flushFrame() {
      for (const [key, callback] of [...frames]) {
        frames.delete(key);
        callback(0);
      }
    },
    expire(ms: number) {
      for (const [key, timer] of [...timers]) {
        if (timer.lead !== ms) continue;
        timers.delete(key);
        timer.callback();
      }
    },
    disconnected: () => disconnected,
  };
}

test("repins the cotizador after load and late layout changes, only if it moved", () => {
  const page = fixture("#cotizador");
  page.flushFrame();
  assert.deepEqual(page.calls, [{ block: "start", inline: "nearest", behavior: "instant" }]);
  page.resize(321);
  page.win.dispatchEvent(new Event("load"));
  page.flushFrame();
  page.resize(450);
  page.flushFrame();
  page.resize(65);
  page.flushFrame();
  assert.equal(page.calls.length, 3);
  page.expire(2_000);
  page.resize(800);
  page.flushFrame();
  assert.equal(page.calls.length, 3);
  assert.equal(page.disconnected(), 1);
  assert.equal(page.timers.size, 0);
});

test("doesn't interfere with other fragments or scrolling already handled by the browser", () => {
  for (const hash of ["", "#servicios", "#cotizador-other"]) {
    const page = fixture(hash, "complete");
    page.flushFrame();
    assert.equal(page.calls.length, 0);
    assert.equal(page.timers.size, 0);
    assert.equal(page.disconnected(), 0);
  }
  const page = fixture("#cotizador", "complete");
  page.resize(65);
  page.flushFrame();
  assert.equal(page.calls.length, 0);
  page.cleanup();
});

test("manual wheel, touch, pointer, keyboard and fragment navigation cancel realignment", () => {
  const pageDown = Object.assign(new Event("keydown"), { key: "PageDown" });
  for (const event of [new Event("wheel"), new Event("touchmove"), new Event("pointerdown"), pageDown, new Event("hashchange")]) {
    const page = fixture("#cotizador");
    page.win.dispatchEvent(event);
    page.win.dispatchEvent(new Event("load"));
    page.resize(500);
    page.flushFrame();
    assert.equal(page.calls.length, 0);
    assert.equal(page.frames.size, 0);
    assert.equal(page.timers.size, 0);
    assert.equal(page.disconnected(), 1);
  }
});

test("fails safe if the full load event never arrives", () => {
  const page = fixture("#cotizador");
  page.expire(8_000);
  page.resize(1000);
  page.flushFrame();
  assert.equal(page.calls.length, 0);
  assert.equal(page.disconnected(), 1);
});
