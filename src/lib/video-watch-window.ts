// Long-running work continues on the server. Only the browser's subscription
// changes with age. Never use a browser deadline as a terminal task status.
export const VIDEO_FAST_WAIT_MS = 30 * 60_000;
export const VIDEO_BACKGROUND_READ_MS = 60_000;
const STREAM_IDLE_MS = 25_000;

export function openVideoReadWindow(parent: AbortSignal, until: number) {
  const window = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function close() {
    clearTimeout(timer);
    parent.removeEventListener("abort", close);
    window.abort();
  }
  function received() {
    if (window.signal.aborted) return;
    clearTimeout(timer);
    const left = until - Date.now();
    if (left <= 0) close();
    else timer = setTimeout(close, Math.min(STREAM_IDLE_MS, left));
  }
  if (parent.aborted) close();
  else {
    parent.addEventListener("abort", close, { once: true });
    received();
  }
  return { signal: window.signal, close, received };
}

// Session-only user preference. A reload should not silently resume a
// deliberately paused watch. No content, credentials or status is stored.
export function pausedVideoWatch(user: string, id: string, paused?: boolean) {
  try {
    const key = "video:paused:" + encodeURIComponent(user) + ":" + encodeURIComponent(id);
    if (paused === true) sessionStorage.setItem(key, "1");
    else if (paused === false) sessionStorage.removeItem(key);
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
