// These prefixes belong to the first-party request IDs written by each workspace.
const requestPrefixes = {
  workspace: ["voice-single-", "voice-dual-", "voice-long-text-", "voice-mix-", "voice-seed-audio-"],
  imitate: ["voice-imitate-"],
  "digital-human": ["digital-speech-", "digital-imitation-"],
  "free-canvas": ["canvas-audio-"],
} as const;

export type VoiceHistorySource = keyof typeof requestPrefixes;
export type VoiceHistoryScope = VoiceHistorySource | "legacy";
const sources = Object.keys(requestPrefixes) as VoiceHistorySource[];

export function parseVoiceHistoryScope(value: string | null): VoiceHistoryScope | null {
  return value === "legacy" || sources.some(source => value === source) ? value as VoiceHistoryScope : null;
}

export function voiceHistorySourceFromRequestId(requestId: string): VoiceHistorySource | undefined {
  return sources.find(source => requestPrefixes[source].some(prefix => requestId.startsWith(prefix)));
}

export function voiceHistoryScopeFromRecord(storedScope: unknown, requestId: string): VoiceHistoryScope {
  if (storedScope === null || storedScope === undefined) return voiceHistorySourceFromRequestId(requestId) ?? "legacy";
  return parseVoiceHistoryScope(typeof storedScope === "string" ? storedScope : null) ?? "legacy";
}

/** Stored provenance is authoritative; the original request ID recovers legacy provenance without rewriting jobs. */
export function voiceHistoryScopeFilter(scope: VoiceHistoryScope): string {
  const metadata = "metadata->>history_surface";
  if (scope === "legacy") {
    const exclusions = sources.flatMap(source => requestPrefixes[source].map(prefix => "client_request_id.not.like." + prefix + "*"));
    return "and(" + metadata + ".is.null," + exclusions.join(",") + ")," + metadata + ".not.in.(" + sources.join(",") + ")";
  }
  const matches = requestPrefixes[scope].map(prefix => "client_request_id.like." + prefix + "*");
  return metadata + ".eq." + scope + ",and(" + metadata + ".is.null,or(" + matches.join(",") + "))";
}
