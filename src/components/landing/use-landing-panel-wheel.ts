import { useEffect, type RefObject } from "react";

const GESTURE_GAP_MS = 170;
const TRAVEL_LOCK_MS = 850;
const ACTIVATION_DELTA = 38;

function childCanScroll(target: Element, root: HTMLElement, direction: number) {
  for (let child: Element | null = target; child && child !== root; child = child.parentElement) {
    const remaining = child.scrollHeight - child.clientHeight;
    if (remaining <= 2 || !["auto", "scroll"].includes(getComputedStyle(child).overflowY)) continue;
    if (direction > 0 ? child.scrollTop < remaining - 2 : child.scrollTop > 2) return true;
  }
  return false;
}

export function useLandingPanelWheel(homeRef: RefObject<HTMLDivElement | null>, paused: boolean) {
  useEffect(() => {
    const home = homeRef.current;
    if (!home || paused) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const panels = [...home.querySelectorAll<HTMLElement>("main > [data-swh-panel]")];
    const header = home.querySelector("header");
    let lastWheelAt = -Infinity;
    let blockedUntil = -Infinity;
    let delta = 0;
    let turned = false;
    const settled = () => { blockedUntil = -Infinity; };

    function onWheel(event: WheelEvent) {
      if (!home || event.defaultPrevented || !event.cancelable || event.ctrlKey || event.metaKey || event.shiftKey ||
          Math.abs(event.deltaY) <= Math.abs(event.deltaX) ||
          getComputedStyle(home).scrollSnapType !== "y mandatory") return;

      const direction = Math.sign(event.deltaY);
      if (event.target instanceof Element && childCanScroll(event.target, home, direction)) return;

      const now = performance.now();
      if (now - lastWheelAt > GESTURE_GAP_MS) {
        turned = false;
        delta = 0;
      }
      lastWheelAt = now;

      if (turned || now < blockedUntil) {
        event.preventDefault();
        turned = true;
        return;
      }

      const viewport = home.getBoundingClientRect();
      const viewportTop = header?.getBoundingClientRect().bottom ?? viewport.top;
      const current = panels.findIndex(panel => panel.getBoundingClientRect().bottom > viewportTop + 3);
      const panel = panels[current]?.getBoundingClientRect();
      const next = panels[current + direction];
      if (!panel) return;
      const remaining = direction > 0 ? panel.bottom - viewport.bottom : viewportTop - panel.top;

      event.preventDefault();
      if (!next && remaining <= 2) return;
      const amount = event.deltaMode === 0 ? event.deltaY : direction * ACTIVATION_DELTA;
      delta = Math.sign(delta) === direction ? delta + amount : amount;
      if (Math.abs(delta) < ACTIVATION_DELTA) return;

      turned = true;
      blockedUntil = now + TRAVEL_LOCK_MS;
      const behavior = reduced.matches ? "instant" : "smooth";
      // At high zoom, let readers finish the current panel before leaving it.
      if (remaining > 2) {
        home.scrollBy({ top: direction * Math.min(remaining, viewport.bottom - viewportTop), behavior });
      } else {
        next.scrollIntoView({ block: direction > 0 ? "start" : "end", behavior });
      }
    }

    home.addEventListener("wheel", onWheel, { passive: false });
    home.addEventListener("scrollend", settled);
    return () => {
      home.removeEventListener("wheel", onWheel);
      home.removeEventListener("scrollend", settled);
    };
  }, [homeRef, paused]);
}
