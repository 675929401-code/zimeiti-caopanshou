// A hint never carries a token, identity, configuration, or any permission.
// Each tab reads its own authorized projection. Remote browsers converge via
// visible-only checks even if the publisher closes before sending the hint.
export type WorkspaceTopic = "image" | "video" | "models" | "menu" | "permissions" | "cover-styles" | "video-appearance";
const eventName = "workspace:published:v1";

export function notifyWorkspaceUpdate(topic: WorkspaceTopic) {
  window.dispatchEvent(new CustomEvent(eventName, { detail: topic }));
  try { localStorage.setItem(eventName, topic + ":" + Date.now() + ":" + Math.random()); }
  catch { /* A storage-restricted window still checks on return. */ }
}

export function observeWorkspaceUpdates(
  topic: WorkspaceTopic, refresh: () => void, interval = 60_000, resumeOnFocus = true,
) {
  let disposed = false;
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = Date.now();
  const visible = () => document.visibilityState !== "hidden" && navigator.onLine !== false;
  function schedule() {
    clearTimeout(timer);
    if (!disposed && visible()) timer = setTimeout(check, interval);
  }
  function check() {
    if (disposed || !visible()) return;
    last = Date.now();
    dirty = false;
    schedule();
    refresh();
  }
  function invalidate(value: unknown) {
    const related = (value === "permissions" && topic === "menu")
      || (value === "models" && (topic === "image" || topic === "video"))
      || (topic === "models" && (value === "image" || value === "video"));
    if (value !== topic && !related) return;
    dirty = true;
    clearTimeout(timer);
    if (visible()) timer = setTimeout(check, 80);
  }
  function resume() {
    if (!visible()) { clearTimeout(timer); return; }
    if (dirty || (resumeOnFocus && Date.now() - last >= 1500)) check();
    else schedule();
  }
  function storage(event: StorageEvent) {
    if (event.key === eventName) invalidate(event.newValue?.split(":")[0]);
  }
  const local = (event: Event) => invalidate((event as CustomEvent).detail);
  window.addEventListener(eventName, local);
  window.addEventListener("storage", storage);
  if (resumeOnFocus) window.addEventListener("focus", resume);
  // Cover already owns a reconnect read, but its periodic timer must restart too.
  window.addEventListener("online", resumeOnFocus ? check : resume);
  window.addEventListener("pageshow", resume);
  document.addEventListener("visibilitychange", resume);
  schedule();
  return () => {
    disposed = true;
    clearTimeout(timer);
    window.removeEventListener(eventName, local);
    window.removeEventListener("storage", storage);
    window.removeEventListener("focus", resume);
    window.removeEventListener("online", resumeOnFocus ? check : resume);
    window.removeEventListener("pageshow", resume);
    document.removeEventListener("visibilitychange", resume);
  };
}

type DirectoryOptions = {
  topic: "image" | "video";
  url: string;
  token?: string | null;
  timeoutMs?: number;
  retryDelays?: readonly number[];
  // Return only after checking the complete DTO. Never accept a broken response as an empty directory.
  apply: (data: { models: unknown[]; workspaceOrdered?: boolean }, initial: boolean) => void;
  fail: (status: number, initial: boolean) => void;
};

/** One observer per mounted directory, scoped to this effect's account and URL.
 * Rechecking never clears the editor or its selection. A publish during an
 * in-flight read supersedes the old request, even if the transport ignores abort. */
export function observeModelDirectory(options: DirectoryOptions) {
  let disposed = false;
  let etag = "";
  let loaded = false;
  let owner: AbortController | undefined;
  const read = async () => {
    if (disposed) return;
    owner?.abort();
    const controller = new AbortController();
    owner = controller;
    const current = () => !disposed && owner === controller && !controller.signal.aborted;
    let status = 0;
    for (const delay of loaded ? [0] : options.retryDelays ?? [0]) {
      if (delay) await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, delay);
        controller.signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
      });
      if (!current()) return;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(options.timeoutMs ?? 12_000)]);
      try {
        const response = await fetch(options.url, {
          cache: "no-store", signal,
          headers: {
            ...(options.token ? { Authorization: "Bearer " + options.token, "x-storyboard-directory": "1" } : {}),
            ...(etag ? { "If-None-Match": etag } : {}),
          },
        });
        if (!current()) return;
        if (response.status === 304 && loaded && etag) return;
        status = response.status;
        if (status === 401 || status === 403) break;
        if (!response.ok) continue;
        const data = await response.json();
        if (!current()) return;
        if (!Array.isArray(data?.models)) throw new Error("Invalid model directory");
        options.apply(data, !loaded);
        etag = response.headers.get("etag") ?? "";
        loaded = true;
        return;
      } catch {
        if (!current()) return;
        status = signal.aborted ? 408 : 0;
      }
    }
    if (!current()) return;
    // Require a complete response after an error, including recovery with the same content.
    etag = "";
    options.fail(status, !loaded);
  };
  const stop = observeWorkspaceUpdates(options.topic, () => void read());
  void read();
  return () => { disposed = true; stop(); owner?.abort(); };
}
