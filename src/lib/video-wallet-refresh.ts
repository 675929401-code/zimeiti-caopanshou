type WalletTask = { localId: number; taskId: string; status: string };

// Only task settlement can affect cash. Do not depend on card order, prompts or progress.
export function videoSettlementKey(tasks: readonly WalletTask[]): string {
  return JSON.stringify(tasks
    .filter(({ status }) => status === "completed" || status === "failed" || status === "cancelled")
    .map(({ localId, taskId, status }) => JSON.stringify([taskId || localId, status]))
    .sort());
}

// The authenticated wallet is authoritative even for recovered jobs and late notifications.
export async function refreshVideoCash(token: string, signal: AbortSignal,
  publish: (balance: number) => void, request: typeof fetch = fetch): Promise<void> {
  if (!token || signal.aborted) return;
  try {
    const response = await request("/api/cash/balance", {
      method: "GET", headers: { Authorization: "Bearer " + token },
      cache: "no-store", redirect: "error", signal,
    });
    if (!response.ok || signal.aborted) return;
    const { balance } = await response.json();
    if (!signal.aborted && Number.isFinite(balance)) publish(balance);
  } catch {
    // Leave the previous confirmed balance intact. Never resubmit a task to recover the wallet.
  }
}
