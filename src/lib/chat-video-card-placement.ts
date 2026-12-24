import { VIDEO_PAGE_DRAFT_MAX_CARDS } from "./video-page-draft";
import type { VideoTaskTransferItem } from "./video-task-transfer";

/** Plan the complete transfer before touching the draft. A single code block
 * may intentionally target a later segment. Occupied cards are never reused. */
export function planChatVideoCards(items: readonly VideoTaskTransferItem[], occupied: readonly boolean[]) {
  if (!items.length || items.length > VIDEO_PAGE_DRAFT_MAX_CARDS || occupied.length > VIDEO_PAGE_DRAFT_MAX_CARDS) return null;
  const positions: number[] = [];
  let next = 0;
  let prior = 0;
  for (const item of items) {
    if (!Number.isSafeInteger(item.order) || item.order <= prior || item.order > VIDEO_PAGE_DRAFT_MAX_CARDS
      || typeof item.prompt !== "string" || !item.prompt.trim() || item.prompt.length > 20_000) return null;
    prior = item.order;
    next = Math.max(next, item.order - 1);
    while (occupied[next]) next++;
    if (next >= VIDEO_PAGE_DRAFT_MAX_CARDS) return null;
    positions.push(next++);
  }
  return positions;
}
