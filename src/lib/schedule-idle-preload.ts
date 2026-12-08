export function scheduleIdlePreload(preload: () => void): () => void {
  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (connection?.saveData || connection?.effectiveType?.endsWith("2g")) return () => {};

  let cancel = () => {};
  const schedule = () => {
    const run = () => {
      if (document.visibilityState === "visible") preload();
    };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(run, { timeout: 1600 });
      cancel = () => window.cancelIdleCallback(id);
    } else {
      const id = window.setTimeout(run, 300);
      cancel = () => window.clearTimeout(id);
    }
  };

  if (document.readyState === "complete") schedule();
  else window.addEventListener("load", schedule, { once: true });

  return () => {
    window.removeEventListener("load", schedule);
    cancel();
  };
}
