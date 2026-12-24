"use client";

import type { ModelCandidateReceipt } from "./model-candidate-receipt";

export interface ModelCandidateNoticeState {
  kind: "staged" | "unknown" | "rejected";
  message: string;
  receipt?: ModelCandidateReceipt;
}

export default function ModelCandidateNotice({ state, onReview, onAcknowledge }: {
  state: ModelCandidateNoticeState | null;
  onReview: () => void;
  onAcknowledge: () => void;
}) {
  if (!state) return null;
  return (
    <div className={` rounded-lg border p-3 text-sm ${state.kind === "staged" ? "border-emerald-500/25 bg-emerald-500/5" : "border-amber-500/30 bg-amber-500/5"}`} role={state.kind === "staged" ? "status" : "alert"} data-testid="model-candidate-save-result" data-result={state.kind}>
      <p className="font-medium">{state.message}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={onReview} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--accent)]">{state.receipt ? "查看变更" : "查看版本"}</button>
        {state.kind === "unknown" && <button type="button" onClick={onAcknowledge} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs hover:bg-[var(--accent)]">已核对结果，继续编辑</button>}
      </div>
    </div>
  );
}
