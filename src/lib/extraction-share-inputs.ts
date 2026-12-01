const shareLinkPattern = /https?:\/\/[^\s<>「」『』“”‘’【】《》〈〉，。；！]+/giu;
const videoIdPattern = /^\d{15,22}$/u;

/** Keep the submission order and preserve each URL's original query and fragment. */
export function extractionShareTargets(value: string): string[] {
  const targets: string[] = [];
  const seen = new Set<string>();
  const add = (target: string, identity: string) => {
    if (seen.has(identity)) return;
    seen.add(identity);
    targets.push(target);
  };
  for (const line of value.split(/\r?\n/u)) {
    const tokens = line.trim().split(/\s+/u);
    if (tokens.every(token => videoIdPattern.test(token))) {
      for (const id of tokens) add(id, id);
      continue;
    }
    for (const match of line.matchAll(shareLinkPattern)) {
      const link = match[0].replace(/[)\]}>]+$/u, '');
      try {
        const parsed = new URL(link);
        if (parsed.hostname && !parsed.username && !parsed.password) add(link, parsed.href);
      } catch { /* Keep scanning the remaining share text. */ }
    }
  }
  return targets;
}

export function textExtractionInputs(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];
  const targets = extractionShareTargets(trimmed);
  // Preserve a single original share, including its description and provider hints.
  return targets.length > 1 ? targets : [trimmed];
}
