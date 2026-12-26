"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AdminImageValidationDialog from "../admin-image-validation-dialog";
import AdminVideoValidationDialog from "../admin-video-validation-dialog";
import { hasPendingProbe, probePhase, reconcileProbes, runPoolProbe } from "./model-pool-probe";
import type { PoolAdmissionTarget } from "@/lib/server/model-pool-admission";

export default function ModelPoolAdmissionChecks({ token, releaseId, previewHash }: { token: string; releaseId: string; previewHash: string }) {
  const [checks, setChecks] = useState<PoolAdmissionTarget[] | null>(null);
  const [selected, setSelected] = useState<PoolAdmissionTarget | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const read = useCallback(async () => {
    const res = await fetch("/api/admin/model-pool-releases", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "prepare-admission", releaseId, previewSha256: previewHash }),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await res.json();
    if (!res.ok || !Array.isArray(data?.checks)) throw Error(data?.error || "无法读取入池检查");
    if (!mounted.current) throw Error("已离开当前候选。");
    setChecks(data.checks);
    setPending(reconcileProbes(releaseId, data.checks));
    return data.checks as PoolAdmissionTarget[];
  }, [token, releaseId, previewHash]);
  async function run(target?: PoolAdmissionTarget, acknowledge = false) {
    if (lock.current) return;
    if (acknowledge && !window.confirm("已核对渠道账单和本次检查记录，确定解除保护？此操作只恢复验证按钮，不会发送付费请求。")) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    try {
      if (target?.modelTable === "llm_models") {
        await runPoolProbe({ releaseId, target, read, acknowledge, send: vision =>
          fetch("/api/admin/llm-test", {
            method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
            body: JSON.stringify({ scope: "saved", model_id: target.probeId, model_type: "text", ...(vision ? { capability: "vision" } : {}) }),
            signal: AbortSignal.timeout(90_000),
          }),
        });
        if (mounted.current && acknowledge) {
          setPending(previous => { const next = new Set(previous); next.delete(target.probeId); return next; });
          setNotice("已重新核对检查结果，未发起付费验证。");
        }
      } else await read();
    } catch (e) {
      if (!mounted.current) return;
      if (target) {
        try {
          if (hasPendingProbe(releaseId, target)) setPending(previous => new Set(previous).add(target.probeId));
        } catch {
          setNotice("浏览器无法记录验证状态，请检查网站存储权限。");
          return;
        }
      }
      setNotice(e instanceof Error ? e.message : "请重新读取原检查结果");
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const close = () => { setSelected(null); void run(); };
  return <div className="mt-3 space-y-2 text-sm">
    <button type="button" disabled={busy} className="rounded-md border px-3 py-1.5" onClick={() => void run()}>{busy ? "检查中…" : checks ? "刷新检查结果" : "测试模型（可选）"}</button>
    {!checks && <p className="text-xs text-slate-600">配置完整即可发布。选择实测会调用供应商，可能产生费用。</p>}
    {checks?.length === 0 && <p>本次调整可直接发布。</p>}
    {checks?.map(row => <div key={row.probeId} className="flex flex-wrap items-center gap-3">
      <span className="min-w-0 break-words">{row.name}</span>
      {row.passed ? <span className="text-emerald-700">已验通</span> : pending.has(row.probeId) ? (
        <>
          <span>结果待核对，请先刷新并检查渠道账单。</span>
          <button type="button" className="rounded-md border px-3 py-1.5" disabled={busy}
            onClick={() => void run(row, true)}>已核对，解除保护</button>
        </>
      ) : (
        <button className="rounded-md border px-3 py-1.5" type="button" disabled={busy}
          onClick={() => row.modelTable === "llm_models" ? void run(row) : setSelected(row)}>
          {row.modelTable === "llm_models" ? (probePhase(row) === "vision" ? "验证三图识别（付费）" : "验证一次对话（付费）")
            : row.modelTable === "cover_models" ? "生成验证图片" : "生成验证视频"}
        </button>
      )}
    </div>)}
    {notice && <p role="status">{notice}</p>}
    {selected?.modelTable === "cover_models" && <AdminImageValidationDialog verificationOnly token={token} modelId={selected.probeId} modelName={selected.name} onClose={close} onPublished={close} />}
    {selected?.modelTable === "video_models" && <AdminVideoValidationDialog verificationOnly token={token} modelId={selected.probeId} modelName={selected.name} onClose={close} onPublished={close} />}
  </div>;
}
