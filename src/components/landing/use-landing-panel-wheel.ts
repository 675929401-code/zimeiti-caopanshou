import { useEffect, type RefObject } from "react";

const GESTURE_GAP_MS = 170;
const TRAVEL_LOCK_MS = 500;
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

    let lastWheelAt = -Infinity;
    let blockedUntil = -Infinity;
    let delta = 0;
    let turned = false;

    function onWheel(event: WheelEvent) {
      if (!home || event.defaultPrevented || !event.cancelable || event.ctrlKey || event.shiftKey ||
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

      const panels = [...home.querySelectorAll<HTMLElement>("main > [data-swh-panel]")];
      const viewport = home.getBoundingClientRect();
      const headerHeight = home.querySelector<HTMLElement>(".swh-header")?.offsetHeight ?? 74;
      const viewportTop = viewport.top + headerHeight;
      const current = panels.findIndex(panel => panel.getBoundingClientRect().bottom > viewportTop + 3);
      const panel = panels[current]?.getBoundingClientRect();
      const next = panels[current + direction];
      if (!panel || !next) return;

      // Tall sections can be read within the viewport before moving to the adjacent section.
      if (direction > 0 ? panel.bottom > viewport.bottom + 8 : panel.top < viewportTop - 8) return;

      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? home.clientHeight : 1;
      delta = Math.sign(delta) === direction ? delta + event.deltaY * scale : event.deltaY * scale;
      if (Math.abs(delta) < ACTIVATION_DELTA) return;

      turned = true;
      blockedUntil = now + TRAVEL_LOCK_MS;
      next.scrollIntoView({ block: "start", behavior: "smooth" });
    }

    home.addEventListener("wheel", onWheel, { passive: false });
    return () => home.removeEventListener("wheel", onWheel);
  }, [homeRef, paused]);
}
