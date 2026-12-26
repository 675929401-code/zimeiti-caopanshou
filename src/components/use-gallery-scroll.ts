"use client";

import { useCallback, useRef, type RefObject } from "react";

// Measure the posters, not the sticky toolbar (its viewport position stops changing).
export function galleryDockTop(scroller: HTMLElement) {
  const posters = scroller.querySelector<HTMLElement>(".promos");
  if (!posters) return 0;
  return Math.ceil(posters.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top +
    scroller.scrollTop + (parseFloat(getComputedStyle(posters).marginBottom) || 0));
}

export function useGalleryScroll(ref: RefObject<HTMLDivElement | null>, enabled: boolean, category: string, query: string) {
  const previous = useRef(category);
  // Authentication may initially render a placeholder. Follow the actual scroller's lifetime.
  return useCallback((element: HTMLDivElement | null) => {
    ref.current = element;
    if (!enabled || !element) return;
    const view = element;
    const switched = previous.current !== category;
    previous.current = category;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const transition = switched && !reduced.matches
      ? view.querySelector(".sq-toolbar + section")?.animate(
        [{ opacity: .82, translate: "0 4px" }, { opacity: 1, translate: "none" }],
        { duration: 160, easing: "ease-out" }) : undefined;

    let direction = 0;
    let held = false;
    let touching = false;
    let idle = 0;
    let frame = 0;
    let lastTop = view.scrollTop;
    let lastDock = 0;
    let quietMs = 80;
    function stop() {
      cancelAnimationFrame(frame);
      clearTimeout(idle);
      frame = direction = 0;
    }
    function finish() {
      frame = 0;
      // The last scroll event can arrive after the animation has finished.
      lastTop = view.scrollTop;
      delete view.dataset.browsing;
    }
    function settle() {
      if (held || touching) return;
      const intent = direction;
      direction = 0;
      if (!intent) return finish();
      const from = view.scrollTop;
      const dock = galleryDockTop(view);
      // No snap points in the list. A native flick can pass both landmarks.
      if (from < 1 || from >= dock - 1 || view.scrollHeight - view.clientHeight < dock - 1) return finish();
      // Mirrored thresholds give a single ordinary wheel detent enough travel in either direction.
      const threshold = Math.min(90, dock * .4);
      const to = from >= (intent > 0 ? threshold : dock - threshold) ? dock : 0;
      const distance = Math.abs(to - from);
      // Only ease the remaining distance. Start on a painted frame so a busy
      // first frame cannot skip the acceleration phase. No overshoot at the dock.
      const duration = reduced.matches
        ? Math.min(115, 70 + distance * .32)
        : Math.min(235, 130 + distance * .48);
      let start: number | undefined;
      const step = (now: number) => {
        start ??= now;
        const t = Math.min(1, (now - start) / duration);
        // Zero velocity at both ends, peak speed one third of the way in.
        view.scrollTop = to + (from - to) * (1 - t) ** 3 * (1 + 3 * t);
        if (t < 1) frame = requestAnimationFrame(step);
        else finish();
      };
      frame = requestAnimationFrame(step);
    }
    function schedule() {
      clearTimeout(idle);
      idle = window.setTimeout(settle, direction ? quietMs : 90);
    }
    function scroll() {
      const top = view.scrollTop;
      if (top === lastTop) return;
      if ((held || touching) && top !== lastTop) direction = Math.sign(top - lastTop);
      lastTop = top;
      if (frame) return;
      if (view.dataset.browsing === undefined) {
        transition?.cancel();
        delete view.dataset.pointerReady;
        view.dataset.browsing = "";
      }
      schedule();
    }
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      stop();
      direction = Math.sign(e.deltaY);
      // Leave native momentum alone. A wheel notch settles sooner than a
      // sequence of small trackpad deltas, which may still be coasting.
      quietMs = e.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || Math.abs(e.deltaY) >= 48 ? 42 : 80;
      schedule();
    }
    function move(e: PointerEvent) {
      if (e.pointerType === "mouse" && (e.movementX || e.movementY) && !held &&
          view.dataset.browsing === undefined && !view.dataset.pointerReady) view.dataset.pointerReady = "true";
    }
    function down() { stop(); held = true; quietMs = 80; }
    function up() { if (held) { held = false; schedule(); } }
    function interrupt() { stop(); held = touching = false; finish(); }
    const events = new AbortController();
    const options = { passive: true, signal: events.signal };
    view.addEventListener("scroll", scroll, options);
    view.addEventListener("wheel", wheel, options);
    view.addEventListener("pointerdown", down, options);
    view.addEventListener("pointermove", move, options);
    view.addEventListener("touchstart", () => { stop(); touching = true; }, options);
    view.addEventListener("touchend", () => { touching = false; schedule(); }, options);
    view.addEventListener("touchcancel", interrupt, options);
    window.addEventListener("pointerup", up, options);
    window.addEventListener("pointercancel", up, options);
    window.addEventListener("keydown", interrupt, options);
    window.addEventListener("resize", interrupt, options);
    window.addEventListener("blur", interrupt, options);
    // The menu can change the poster height without resizing the window.
    const resize = new ResizeObserver(() => {
      const dock = galleryDockTop(view);
      if (dock && lastDock && dock !== lastDock && Math.abs(view.scrollTop - lastDock) < 2 && !direction && !frame) {
        view.scrollTop = dock;
      }
      lastDock = dock;
    });
    resize.observe(view);
    if (view.firstElementChild) resize.observe(view.firstElementChild);
    return () => {
      ref.current = null;
      resize.disconnect();
      events.abort();
      transition?.cancel();
      delete view.dataset.pointerReady;
      interrupt();
    };
  }, [enabled, category, query, ref]);
}
