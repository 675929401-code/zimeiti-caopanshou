"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AdminImageValidationDialog from "../admin-image-validation-dialog";
import AdminVideoValidationDialog from "../admin-video-validation-dialog";
import type { PoolAdmissionTarget } from "@/lib/server/model-pool-admission";

export default function ModelPoolAdmissionChecks({ token, releaseId, previewHash, onReady }: { token: string; releaseId: string; previewHash: string; onReady: (hash: string) => void }) {
  const [checks, setChecks] = useState<PoolAdmissionTarget[] | null>(null);
  const [selected, setSelected] = useState<PoolAdmissionTarget | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const read = useCallback(async () => {
    const res = await fetch("/api/admin/model-pool-releases", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ action: "prepare-admission", releaseId, previewSha256: previewHash }) });
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.checks)) throw Error(data.error || "无法读取入池检查");
    if (mounted.current) {
      setChecks(data.checks);
      onReady(data.checks.every((row: PoolAdmissionTarget) => row.passed) ? previewHash : "");
    }
  }, [token, releaseId, previewHash, onReady]);
  useEffect(() => {
    onReady("");
  }, [onReady, previewHash]);
  async function run(target?: PoolAdmissionTarget) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setNotice("");
    try {
      if (target && target.modelTable === "llm_models") {
        const response = await fetch("/api/admin/llm-test", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ scope: "saved", model_id: target.probeId, model_type: "text", ...(target.needsVision && target.textPassed ? { capability: "vision" } : {}) }) });
        const data = await response.json();
        if (!response.ok || !data.success) throw Error(data.message || data.error || "本次对话未通过");
      }
      await read();
    } catch (e) { if (mounted.current) setNotice(e instanceof Error ? e.message : "请重新读取原检查结果"); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  const close = () => { setSelected(null); void run(); };
  return <div className="mt-3 space-y-2 text-sm">
    <button type="button" disabled={busy} className="rounded-md border px-3 py-1.5" onClick={() => void run()}>{busy ? "检查中…" : checks ? "刷新检查结果" : "准备入池检查"}</button>
    {checks?.length === 0 && <p>本次调整可直接发布。</p>}
    {checks?.map(row => <div key={row.probeId} className="flex items-center gap-3">
      <span>{row.name}</span>{row.passed ? <span className="text-emerald-700">已验通</span> :
      <button className="rounded-md border px-2 py-1" type="button" disabled={busy} onClick={() => row.modelTable === "llm_models" ? void run(row) : setSelected(row)}>{row.modelTable === "llm_models" ? (row.needsVision && row.textPassed ? "验证三图识别（付费）" : "验证一次对话（付费）") : row.modelTable === "cover_models" ? "生成验证图片" : "生成验证视频"}</button>}
    </div>)}
    {notice && <p role="status">{notice}</p>}
    {selected?.modelTable === "cover_models" && <AdminImageValidationDialog verificationOnly token={token} modelId={selected.probeId} modelName={selected.name} onClose={close} onPublished={close} />}
    {selected?.modelTable === "video_models" && <AdminVideoValidationDialog verificationOnly token={token} modelId={selected.probeId} modelName={selected.name} onClose={close} onPublished={close} />}
  </div>;
}
