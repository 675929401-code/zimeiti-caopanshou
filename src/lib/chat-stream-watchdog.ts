import { STORY_DIRECTOR_HIGH_ENERGY_AGENT_ID, STORY_DIRECTOR_MOVIE_AGENT_ID } from "./story-director-overtime-gate";

export function chatStreamWatchdogTimeout(agentId: unknown): number {
  return agentId === STORY_DIRECTOR_HIGH_ENERGY_AGENT_ID || agentId === STORY_DIRECTOR_MOVIE_AGENT_ID ? 2_400_000 : 300_000;
}

type WatchdogController = Pick<AbortController, "signal" | "abort">;
type ExpiredStream = { conversationId: string; controller: WatchdogController; timeoutMs: number };

/** Timers belong to a controller registration. Only verified director progress
 * can renew an existing timer. A rerender or a keepalive cannot renew it. */
export function createChatStreamWatchdog<TTimer>(ports: {
  setTimeout: (callback: () => void, timeoutMs: number) => TTimer;
  clearTimeout: (timer: TTimer) => void;
  onExpire?: (stream: ExpiredStream) => boolean | void;
}) {
  type Entry = ExpiredStream & { agentId: unknown; timer?: TTimer; generation: number; onAbort: () => void };
  const entries = new Map<string, Entry>();
  const clear = (conversationId: string, controller?: WatchdogController): void => {
    const entry = entries.get(conversationId);
    if (!entry || (controller && entry.controller !== controller)) return;
    entries.delete(conversationId);
    if (entry.timer !== undefined) ports.clearTimeout(entry.timer);
    entry.controller.signal.removeEventListener("abort", entry.onAbort);
  };
  const arm = (entry: Entry) => {
    const { conversationId, controller } = entry;
    const generation = ++entry.generation;
    if (entry.timer !== undefined) ports.clearTimeout(entry.timer);
    entry.timer = ports.setTimeout(() => {
      if (entries.get(conversationId) !== entry || generation !== entry.generation) return;
      clear(conversationId, controller);
      if (!controller.signal.aborted && ports.onExpire?.(entry) !== false) controller.abort();
    }, entry.timeoutMs);
  };
  return {
    register(conversationId: string, controller: WatchdogController, agentId: unknown): void {
      const existing = entries.get(conversationId);
      if (existing?.controller === controller) return;
      clear(conversationId);
      if (controller.signal.aborted) return;
      const entry: Entry = { conversationId, controller, agentId, generation: 0, timeoutMs: chatStreamWatchdogTimeout(agentId),
        onAbort: () => clear(conversationId, controller) };
      entries.set(conversationId, entry);
      controller.signal.addEventListener("abort", entry.onAbort, { once: true });
      arm(entry);
    },
    directorProgress(conversationId: string, controller: WatchdogController): void {
      const entry = entries.get(conversationId);
      if (entry?.agentId !== STORY_DIRECTOR_HIGH_ENERGY_AGENT_ID || entry.controller !== controller || controller.signal.aborted) return;
      arm(entry);
    },
    clear,
    clearAll(): void { for (const conversationId of entries.keys()) clear(conversationId); },
    size(): number { return entries.size; },
  };
}
