type Receipt = {
  id: string;
  imageClientRequestId?: string;
  imageBillingState?: string;
  imagePriceCharged?: number;
  videoClientRequestId?: string;
  videoTaskId?: string;
  videoBillingState?: string;
  videoPriceCharged?: number;
};

// Only billing transitions matter. Never infer a wallet balance from a quote,
// progress, or a replayed receipt. Ignore card order and editor-only updates.
export function storyboardWalletReceipts(cards: readonly Receipt[]): string {
  const receipts: string[] = [];
  for (const card of cards) {
    if (card.imageBillingState && card.imageBillingState !== "pending") {
      receipts.push(JSON.stringify(["image", card.imageClientRequestId || card.id,
        card.imageBillingState, card.imagePriceCharged]));
    }
    if (card.videoBillingState && card.videoBillingState !== "pending") {
      receipts.push(JSON.stringify(["video", card.videoClientRequestId || card.videoTaskId || card.id,
        card.videoBillingState, card.videoPriceCharged]));
    }
  }
  return JSON.stringify(receipts.sort());
}

// A receipt may have been restored after a reload. Ask for the authoritative
// cash balance instead of subtracting the price again on the client.
export async function readStoryboardCash(userId: string, token: string, signal: AbortSignal,
  request: typeof fetch = fetch): Promise<number | undefined> {
  if (!userId || !token || signal.aborted) return;
  try {
    const response = await request(`/api/credits?user_id=${encodeURIComponent(userId)}&include_transactions=0`, {
      method: "GET", headers: { Authorization: `Bearer ${token}` }, signal,
      cache: "no-store", redirect: "error",
    });
    if (!response.ok || signal.aborted) return;
    const { cashBalance } = await response.json();
    if (!signal.aborted && typeof cashBalance === "number" && Number.isFinite(cashBalance)) return cashBalance;
  } catch {
    // Keep the last confirmed balance on failure. Never repeat the generation.
  }
}
