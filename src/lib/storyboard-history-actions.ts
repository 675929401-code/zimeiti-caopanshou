import { hasHistoryContent, orderedShots, shotState, type HistoryShot, type ShotMedia } from "./storyboard-history-export";
import { needsStoryboardVideoSubmission } from "./storyboard-video-model-selection";
import { inferStoryboardNarration } from "./storyboard-single-frame-video-prompt";

export type HistoryIntent = { kind: ShotMedia; cardId?: string };
export type HistoryQuote = { ids: string[]; reason: string; model: string; cost: string; fingerprint: string };

export function shotNarration(card: HistoryShot) {
  return card.narration?.trim() || inferStoryboardNarration(card.label);
}

// A preview that expired or failed to load is still a completed attempt.
export function canRequestMissing(card: HistoryShot, kind: ShotMedia) {
  if (!hasHistoryContent(card)) return false;
  if (kind === "video") {
    return needsStoryboardVideoSubmission(card) && !(card.videoStatus === "idle" && card.videoTaskId);
  }
  return !card.imageRetryBlocked && !card.imageRecoveryReady && !card.imageUrl
    && (card.imageStatus === "idle" || card.imageStatus === "failed");
}

export function historyTargets(cards: HistoryShot[], intent: HistoryIntent) {
  return orderedShots(cards).filter(card => (!intent.cardId || card.id === intent.cardId)
    && canRequestMissing(card, intent.kind));
}

export function historySelection(cards: HistoryShot[], checked: ReadonlySet<string> | null, kind: ShotMedia, now: number) {
  return orderedShots(cards).filter(card => (!checked || checked.has(card.id)) && shotState(card, kind, now) === "可用");
}

// Never silently expand or substitute a confirmed batch after asynchronous preflight.
export function sameHistoryTargets(ids: readonly string[], cards: { id: string }[]) {
  return ids.length > 0 && ids.length === cards.length && cards.every((card, index) => card.id === ids[index]);
}
