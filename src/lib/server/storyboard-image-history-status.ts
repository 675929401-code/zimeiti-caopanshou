import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { imageFailureBillingReferenceId, imageFailureBillingStateFromOperations, imageTerminalFailureMessage, parseImageTerminalFailure } from "../image-failure-history";
import { storyboardImageReceiptMatchesCard } from "../storyboard-image-result-state";

type Card = Record<string, unknown>;
type Receipt = {
  record_id: string; client_idempotency_key: string; client_trace_id: string; request_surface: string | null;
  state: string; response: unknown; payload_fingerprint: string; delivery_asset_id?: string | null;
};

// Mutate only the response copy. A missing network reply, a failed database read
// or an unacknowledged provider dispatch is never proof of rejection.
export async function projectImageOutcomes(db: SupabaseClient, owner: string, runId: string,
  cards: Card[], keys: string[], receipts: Receipt[], now = Date.now()) {
  const candidates = [];
  for (const key of new Set(keys)) {
    if (!/^imgkey_[a-f0-9]{64}$/u.test(key)) continue;
    const matching = cards.filter(c => c.imageClientRequestId === key);
    if (matching.length !== 1) continue;
    const card = matching[0];
    if (card.imageUrl || card.imageRecordId || card.imageAssetId || card.imageRef || card.imageStorageKey ||
      card.imageRecoveryReady || Number(card.imagePriceCharged) > 0 ||
      !(card.imageRetryBlocked || card.imageStatus === "queued" || card.imageStatus === "running") ||
      card.imageStatus === "cancelled" || card.imageStatus === "done") continue;
    const rows = receipts.filter(r => r.client_idempotency_key === key);
    const row = rows[0];
    if (rows.length > 1 || (row && (!storyboardImageReceiptMatchesCard(card, row)
      || row.request_surface !== "storyboard-workbench" || row.delivery_asset_id))) continue;
    const rejected = row?.state === "failed_unknown" ? parseImageTerminalFailure(row.response, row.payload_fingerprint) : null;
    if (row && !rejected) continue;
    if (!row) {
      // Modern strict claims are durable before dispatch. Legacy, incomplete,
      // fresh or ambiguous requests remain locked for original-order lookup.
      const snap = card.imageRequestSnapshot as Card | undefined;
      const started = Number(card.imageSubmittedAt);
      if (!Number.isFinite(started) || started <= 0 || now - started < 15 * 60_000
        || card.imageBillingState !== "pending" || !card.imageRetryBlocked
        || card.imageClientTraceId !== "imgtrace_" + key.slice(7)
        || !snap || snap.runId !== runId || snap.cardId !== card.id || snap.strictSingleSubmit !== true
        || !Number.isSafeInteger(snap.attemptOrdinal) || (Number(snap.attemptOrdinal) < 1)
        || snap.attemptOrdinal !== card.imageAttemptOrdinal) continue;
    }
    const recordId = createHash("sha256").update(owner + "\0" + key).digest("hex");
    if (row && row.record_id !== recordId) continue;
    candidates.push({ card, key, rejected, recordId, ref: imageFailureBillingReferenceId(owner, key) });
  }
  if (!candidates.length) return;
  const refs = candidates.map(c => c.ref);
  // Holds require a matching request (FK) and failed_unknown releases a hold
  // transactionally. Recheck that parent by canonical ID, plus trace and wallet,
  // without granting access to private holds or looking at another user's rows.
  const [parents, wallet, traces] = await Promise.all([
    db.from("image_generation_requests").select("record_id,state,client_idempotency_key")
      .eq("user_id", owner).in("record_id", candidates.map(c => c.recordId)),
    db.from("wallet_operations").select("idempotency_key,operation_kind,amount,status").eq("user_id", owner)
      .in("idempotency_key", refs.flatMap(ref => [ref, ref + ":release"])),
    db.from("image_generation_requests").select("client_trace_id,client_idempotency_key").eq("user_id", owner)
      .in("client_trace_id", candidates.map(c => "imgtrace_" + c.key.slice(7))),
  ]);
  if ([parents, wallet, traces].some(r => r.error || !Array.isArray(r.data))) return;
  for (const { card, key, rejected, recordId, ref } of candidates) {
    const conflicts = traces.data!.some(r => r.client_trace_id === "imgtrace_" + key.slice(7)
      && (!rejected || r.client_idempotency_key !== key));
    if (conflicts) continue;
    const parent = parents.data!.find(r => r.record_id === recordId);
    if (rejected ? parent?.state !== "failed_unknown" || parent.client_idempotency_key !== key : Boolean(parent)) continue;
    const billing = imageFailureBillingStateFromOperations({ billingReferenceId: ref, billingExempt: false, operations: wallet.data! });
    if (billing.state !== "not_charged") continue;
    card.imageStatus = rejected?.code === "STORYBOARD_IMAGE_STOPPED" ? "cancelled" : "failed";
    card.imageError = rejected ? imageTerminalFailureMessage(rejected) : "未查到生图受理或扣费记录，可手动重试。";
    card.imageRetryBlocked = false;
    card.imageWaitStopped = !rejected;
    card.imageBillingState = "not_charged";
    card.imageRecoveryReady = false;
    if (rejected) {
      delete card.imageClientRequestId;
      delete card.imageClientTraceId;
      delete card.imageRequestSnapshot;
      delete card.imageClientRequestFingerprint;
    }
  }
}
