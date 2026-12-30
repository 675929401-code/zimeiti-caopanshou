import { useEffect, useRef, useState } from "react";

// Lock before React commits the disabled button. A new attempt on the
// same card is independent of any old response that is still in flight.
export function useVideoStop(owner: string) {
  const requests = useRef(new Map<string, AbortController>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const active = requests.current;
    return () => {
      for (const job of active.values()) job.abort();
      active.clear();
    };
  }, [owner]);

  async function once(id: string, action: (signal: AbortSignal) => Promise<void>) {
    const active = requests.current;
    if (!id || active.has(id)) return;
    const controller = new AbortController();
    active.set(id, controller);
    setBusy(new Set(active.keys()));
    try {
      await action(controller.signal);
    } finally {
      if (active.get(id) === controller) {
        active.delete(id);
        setBusy(new Set(active.keys()));
      }
    }
  }
  return { busy, once };
}
