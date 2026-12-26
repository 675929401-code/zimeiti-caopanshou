import type { PoolAdmissionTarget } from "@/lib/server/model-pool-admission";

export function probePhase(row: PoolAdmissionTarget) {
  return row.needsVision && row.textPassed ? "vision" : "text";
}

// Only opaque identifiers and the attempted phase are stored. Never cache the token or response.
export function probeKey(releaseId: string, row: PoolAdmissionTarget) {
  return ["pool-probe-v1", releaseId, row.probeId, probePhase(row)].join(":");
}

export function hasPendingProbe(releaseId: string, row: PoolAdmissionTarget) {
  return localStorage.getItem(probeKey(releaseId, row)) !== null;
}

export function reconcileProbes(releaseId: string, checks: PoolAdmissionTarget[]) {
  const pending = new Set<string>();
  for (const row of checks) {
    if (row.modelTable !== "llm_models") continue;
    if (row.textPassed || row.passed) localStorage.removeItem(probeKey(releaseId, { ...row, textPassed: false }));
    if (row.visionPassed || row.passed) localStorage.removeItem(probeKey(releaseId, { ...row, textPassed: true, needsVision: true }));
    if (!row.passed && hasPendingProbe(releaseId, row)) pending.add(row.probeId);
  }
  return pending;
}

const unknown = "验证结果待核对。请先刷新检查结果并核对渠道账单，避免重复付费。";

type Action = {
  releaseId: string;
  target: PoolAdmissionTarget;
  read: () => Promise<PoolAdmissionTarget[]>;
  send: (vision: boolean) => Promise<Response>;
  acknowledge?: boolean;
};

// Recheck the original release under the same browser lock before *any* paid dispatch.
// An obsolete text click must never become a vision request after the refresh.
export async function runPoolProbe({ releaseId, target, read, send, acknowledge }: Action) {
  const key = probeKey(releaseId, target);
  const run = async () => {
    const fresh = (await read()).find(row => row.probeId === target.probeId && row.targetId === target.targetId);
    if (!fresh || fresh.modelTable !== "llm_models" || fresh.passed || probePhase(fresh) !== probePhase(target)) return;
    if (acknowledge) {
      localStorage.removeItem(key);
      return;
    }
    if (hasPendingProbe(releaseId, target)) throw Error(unknown);
    localStorage.setItem(key, "pending");
    let response: Response, data;
    try {
      response = await send(probePhase(target) === "vision");
      data = await response.json();
    } catch {
      throw Error(unknown);
    }
    if (data?.success === false && data.paidProbeUsed === false) {
      localStorage.removeItem(key);
      throw Error(data.message || "本次验证未发出，请核对配置。");
    }
    if (!response.ok || data?.success !== true || data.evidence?.evidenceRecorded !== true) {
      throw Error(unknown);
    }
    // Acknowledgement from the diagnostic endpoint alone does not prove admission.
    await read();
    if (hasPendingProbe(releaseId, target)) throw Error(unknown);
  };
  if (!navigator.locks) return run();
  return navigator.locks.request(key, { ifAvailable: true }, async lock => {
    if (!lock) throw Error("另一个页面正在验证该模型，请稍后刷新检查结果。");
    await run();
  });
}
