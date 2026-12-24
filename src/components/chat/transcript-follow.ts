// One controller for the visible transcript and the open Markdown fence.
// No message text, provider state or scroll position is shared across chats.
const OPEN_CODE = ".render-layer-streaming [data-streaming-code] .code-block-pre";
const atEnd = (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop <= 2;

export function attachTranscriptFollow(container: HTMLElement, showJump: (show: boolean) => void) {
  const content = container.firstElementChild;
  const positions = new WeakMap<HTMLElement, number>();
  let active: HTMLElement | null = null;
  let pausedBy: HTMLElement | null = null;
  let lastStreamedBox: HTMLElement | null = null;
  let frame: number | null = null;
  let touchY: number | undefined;

  function pin(el: HTMLElement) {
    if (!atEnd(el)) el.scrollTop = el.scrollHeight - el.clientHeight;
    positions.set(el, el.scrollTop);
  }

  function update() {
    frame = null;
    const next = container.querySelector<HTMLElement>(OPEN_CODE);
    // A closing fence can bring one last line. Finish that box once, then
    // leave the reader's position in every completed box alone.
    if (active && active !== next && !pausedBy && container.contains(active)) pin(active);
    active = next;
    if (active) lastStreamedBox = active;
    // A reflow or a closed code block can remove the last scrollable range.
    // Never leave a jump button on screen when the entire reply already fits.
    if (pausedBy && container.scrollHeight <= container.clientHeight + 2 &&
        (!container.contains(pausedBy) || atEnd(pausedBy))) pausedBy = null;
    if (pausedBy) {
      showJump(true);
      return;
    }
    if (active) pin(active);
    pin(container);
    showJump(false);
  }

  function schedule() {
    if (frame === null) frame = requestAnimationFrame(update);
  }

  function resume() {
    // The reply may already have completed while the reader was above it.
    if (pausedBy && lastStreamedBox && container.contains(lastStreamedBox)) pin(lastStreamedBox);
    pausedBy = null;
    showJump(false);
    schedule();
  }

  function pause(el: HTMLElement) {
    pausedBy = el;
    showJump(true);
  }

  function onScroll(event: Event) {
    const el = event.target;
    if (!(el instanceof HTMLElement) || (el !== container && el !== active && el !== pausedBy)) return;
    const previous = positions.get(el);
    positions.set(el, el.scrollTop);
    if (atEnd(el)) {
      if (pausedBy && ((el === container && (pausedBy === container || (previous !== undefined && el.scrollTop > previous + 1)))
        || (pausedBy === el && atEnd(container)))) resume();
      return;
    }
    // Content may have grown again by the time our own scroll event arrives.
    // Only a real move toward older lines should detach the reader.
    if (previous !== undefined && el.scrollTop < previous - 1) pause(el);
  }

  function readEarlier(target: EventTarget | null) {
    const pre = target instanceof Element ? target.closest<HTMLElement>(".code-block-pre") : null;
    if (pre && pre.scrollTop > 1) pause(pre);
    else if (container.scrollTop > 1) pause(container);
  }

  function onWheel(event: WheelEvent) {
    if (!event.ctrlKey && event.deltaY < 0) readEarlier(event.target);
  }
  function onStart(event: TouchEvent) { touchY = event.touches[0]?.clientY; }
  function onMove(event: TouchEvent) {
    const y = event.touches[0]?.clientY;
    if (touchY !== undefined && y !== undefined && y > touchY + 4) readEarlier(event.target);
    touchY = y;
  }

  // The locator is anchored to the editor, so it needs no viewport measurements.
  const resize = new ResizeObserver(schedule);
  // A capped code viewport stops resizing. Watch its incoming text too and
  // coalesce both layout signals into a single frame.
  const mutation = new MutationObserver(() => {
    if (active || container.classList.contains("chat-streaming")) schedule();
  });
  resize.observe(container);
  if (content) {
    resize.observe(content);
    mutation.observe(content, { childList: true, subtree: true, characterData: true });
  }
  container.addEventListener("scroll", onScroll, true);
  container.addEventListener("wheel", onWheel, { passive: true });
  container.addEventListener("touchstart", onStart, { passive: true });
  container.addEventListener("touchmove", onMove, { passive: true });
  resume();
  return {
    resume,
    disconnect() {
      if (frame !== null) cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      container.removeEventListener("scroll", onScroll, true);
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("touchstart", onStart);
      container.removeEventListener("touchmove", onMove);
    },
  };
}
