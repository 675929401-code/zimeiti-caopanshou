"use client";

import { useRef, useState } from "react";
import { Download, FileUp } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  MODEL_EXCHANGE_BYTES, MODEL_EXCHANGE_LIMIT, MODEL_EXCHANGE_SCHEMA,
  portableExchangeRow, readModelExchangeManifest, parseModelExchangeRow, type ExchangeType,
} from "@/lib/model-exchange";
import { modelMutationAttempt, type ModelMutationAttempt } from "@/components/admin/model-mutation-request";
import { formatModelPrice } from "@/lib/model-connection-summary";

type Row = Record<string, unknown> & { model_type: string };
type PreviewRow = {
  row: number;
  name?: string;
  type?: ExchangeType;
  endpoint?: string;
  protocol?: string;
  status: "ready" | "invalid" | "exists";
  message?: string;
  pricing?: { input?: unknown; output?: unknown; cache?: unknown; margin?: unknown; cost?: unknown; sell?: unknown; unit?: unknown; resolutionPrices?: unknown };
};
type Preview = { rows: PreviewRow[]; ready: number; canStage: boolean; previewSha256: string };
type Props = {
  token: string;
  models: Row[];
  activeType: ExchangeType;
  onClose: () => void;
  onStaged: (id: string, requestId: string) => void;
};
const kindNames = { drawing: "绘图", video: "视频", text: "对话与文本" };
const action = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm hover:bg-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50";
const unitNames: Record<string, string> = { per_use: "次", per_job: "次", per_second: "秒", output_second: "输出秒", input_output_second: "输入与输出秒", token: "百万 Token" };

function downloadJson(name: string, models: unknown[]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ schema: MODEL_EXCHANGE_SCHEMA, models }, null, 2) + "\n"], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pricingSummary(row: PreviewRow) {
  const p = row.pricing;
  if (!p) return row.message || "";
  if (row.type === "text") {
    const costToSale = 1 / (1 - Number(p.margin) / 100);
    const price = (amount: number) => formatModelPrice(amount * costToSale);
    return `每百万 Token 售价 输入 ¥${price(Number(p.input))}、输出 ¥${price(Number(p.output))}、缓存 ¥${price(Math.min(Number(p.cache), Number(p.input)))}，毛利率 ${formatModelPrice(p.margin)}%`;
  }
  const tiers = p.resolutionPrices && typeof p.resolutionPrices === "object" ? Object.keys(p.resolutionPrices).length : 0;
  return `成本 ¥${formatModelPrice(p.cost)} · 售价 ¥${formatModelPrice(p.sell)} / ${unitNames[String(p.unit)] || String(p.unit)}${tiers ? ` · ${tiers} 档分辨率` : ""}`;
}

export function ModelExchangePanel({ token, models, activeType, onClose, onStaged }: Props) {
  const [type, setType] = useState(activeType);
  const [exportPage, setExportPage] = useState(0);
  const [sourceId, setSourceId] = useState("");
  const [contents, setContents] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"preview" | "stage" | null>(null);
  const [message, setMessage] = useState("");
  const [unknownRequest, setUnknownRequest] = useState("");
  const attempt = useRef<ModelMutationAttempt | null>(null);
  const inFlight = useRef(false);
  const available = models.flatMap(model => {
    if (model.model_type !== type) return [];
    const row = portableExchangeRow(type, model);
    return row ? [row] : [];
  });
  const candidates = available.filter(row => row.credential_source).filter(row =>
    models.some(model => model.model_type === type && `${type}:${model.id}` === row.credential_source && model.is_active !== false && model.is_hidden !== true),
  );
  const selected = candidates.find(row => row.credential_source === sourceId);

  const exportParts = Math.ceil(available.length / MODEL_EXCHANGE_LIMIT);
  const exportStart = exportPage * MODEL_EXCHANGE_LIMIT;
  const exportRows = available.slice(exportStart, exportStart + MODEL_EXCHANGE_LIMIT);
  const exportCurrent = () => downloadJson(`模型资源-${type}-${exportPage + 1}.json`, exportRows);
  const downloadTemplate = () => {
    if (!selected) return;
    const config = { ...(selected.api_protocol_config as Record<string, unknown> || {}) };
    for (const key of ["resolution_prices", "resolution_cost_prices", "token_cost_prices_per_million",
      "token_sale_prices_per_million", "reference_image_unit_cost", "reference_image_unit_price"]) delete config[key];
    downloadJson(`模型导入模板-${type}.json`, [{
      model_type: type, name: "新模型显示名称", model_name: "replace-with-supplier-model-id",
      provider: selected.provider, api_endpoint: selected.api_endpoint, protocol_type: selected.protocol_type,
      credential_source: selected.credential_source, api_protocol_config: config,
    }]);
  };
  const secureSource = type === "text" ? candidates.find(row => row.model_name === "gpt-6-sol" && String(row.api_endpoint).startsWith("https://token.secure-skill.com/"))
    || candidates.find(row => String(row.api_endpoint).startsWith("https://token.secure-skill.com/")) : null;
  const loadSecureIntake = () => {
    if (!secureSource) return;
    const draft = ["gpt-6.2-sol", "gpt-6.2-astra"].map(model_name => ({
      model_type: "text", name: model_name === "gpt-6.2-sol" ? "GPT-6.2 Sol · Secure Skill" : "GPT-6.2 Astra · Secure Skill",
      model_name, credential_source: secureSource.credential_source,
      api_endpoint: secureSource.api_endpoint, provider: secureSource.provider, protocol_type: secureSource.protocol_type,
      ...(Number(secureSource.max_context_tokens) > 0 ? { max_context_tokens: Number(secureSource.max_context_tokens) } : {}),
      cost_markup_percent: 10,
    }));
    setContents(JSON.stringify({ schema: MODEL_EXCHANGE_SCHEMA, models: draft }, null, 2));
    setPreview(null);
    setMessage("请填写两款模型的输入、输出和缓存成本，并核对供应商接口与上下文限制。");
  };
  async function submit(operation: "preview" | "stage") {
    if (inFlight.current || unknownRequest || (operation === "stage" && !preview?.canStage)) return;
    setMessage("");
    let manifest: unknown;
    try {
      if (new TextEncoder().encode(contents).length > MODEL_EXCHANGE_BYTES - 1024) throw new Error("清单超过 256 KB");
      manifest = JSON.parse(contents.replace(/^\uFEFF/u, ""));
      const rows = readModelExchangeManifest(manifest);
      const invalid: PreviewRow[] = [];
      rows.forEach((row, index) => {
        try { parseModelExchangeRow(row); }
        catch (error) { invalid.push({ row: index + 1, status: "invalid", message: (error as Error).message }); }
      });
      if (invalid.length) { setPreview({ rows: invalid, ready: 0, canStage: false, previewSha256: "" }); return; }
    } catch (error) { setMessage(error instanceof SyntaxError ? "文件不是有效的 JSON，请按模板修改" : (error as Error).message); return; }
    const body = { action: operation, manifest, ...(operation === "stage" ? { previewSha256: preview?.previewSha256 } : {}) };
    if (operation === "stage") attempt.current = modelMutationAttempt(attempt.current, "POST", body);
    const requestId = operation === "stage" ? attempt.current?.id : undefined;
    inFlight.current = true;
    setBusy(operation);
    let status: number | undefined;
    try {
      const res = await fetch("/api/admin/models?mode=exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(requestId ? { "Idempotency-Key": requestId } : {}) },
        body: JSON.stringify(body),
      });
      status = res.status;
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "操作失败，请重新读取模型池");
      if (operation === "preview") {
        if (!Array.isArray(result.rows) || typeof result.previewSha256 !== "string") throw new Error("预检回执格式无效");
        setPreview(result as Preview);
      } else {
        const id = result.result?.release?.id;
        if (!id || !requestId) throw new Error("未收到候选版本编号");
        onStaged(id, requestId);
      }
    } catch (error) {
      const uncertain = requestId && (status === undefined || status >= 500 || status < 300);
      if (uncertain) {
        setUnknownRequest(requestId);
        setMessage("保存结果待确认。请先查原提交记录，避免重复保存。");
      } else {
        setMessage(error instanceof Error ? error.message : "操作未完成");
        if (operation === "stage") setPreview(null);
      }
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }
  const readReceipt = async () => {
    if (!unknownRequest || inFlight.current) return;
    inFlight.current = true;
    try {
      const response = await fetch(`/api/admin/model-pool-releases?requestId=${encodeURIComponent(unknownRequest)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const data = await response.json();
      const id = data.receipt?.candidateId || data.receipt?.candidate_id || data.receipt?.releaseId;
      if (response.ok && typeof id === "string") onStaged(id, unknownRequest);
      else setMessage("暂未读到候选，请保留原清单和提交记录。");
    } catch { setMessage("暂时无法核对原提交记录。"); }
    finally { inFlight.current = false; }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !inFlight.current) onClose(); }}>
      <DialogContent className="max-h-[92dvh] max-w-4xl overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--card)] p-6">
        <DialogTitle>批量导入与导出</DialogTitle>
        <DialogDescription>导出包含接口、协议、计费字段和凭据引用。上传预检通过后可保存为同一个候选版本。</DialogDescription>
        <div className="mt-2 flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-4">
          <select aria-label="模型类型" value={type} onChange={event => { setType(event.target.value as ExchangeType); setSourceId(""); setExportPage(0); }} className={action}>
            {Object.entries(kindNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          {exportParts > 1 && <select aria-label="导出卷次" value={exportPage} onChange={event => setExportPage(Number(event.target.value))} className={action}>
            {Array.from({ length: exportParts }, (_, index) => <option key={index} value={index}>第 {index + 1} 卷</option>)}
          </select>}
          <button type="button" className={action} onClick={exportCurrent} disabled={!exportRows.length}><Download size={15} aria-hidden />导出 {exportRows.length} 条</button>
          <select aria-label="模板凭据来源" value={sourceId} onChange={event => setSourceId(event.target.value)} className={action + " min-w-52 max-w-80"}>
            <option value="">模板选择已有渠道凭据</option>
            {candidates.map(row => <option key={String(row.credential_source)} value={String(row.credential_source)}>{String(row.name)} · {String(row.protocol_type)}</option>)}
          </select>
          <button type="button" className={action} disabled={!selected} onClick={downloadTemplate}>下载模板</button>
          {secureSource && <button type="button" onClick={loadSecureIntake} disabled={Boolean(busy || unknownRequest)} className={action}>载入 GPT‑6.2 条目</button>}
        </div>
        <div className="grid gap-3">
          <label className="grid gap-1.5 text-sm font-medium">
            <span className="flex items-center gap-1.5"><FileUp size={15} aria-hidden />上传模型清单</span>
            <input type="file" accept=".json,application/json" disabled={Boolean(busy || unknownRequest)} onChange={event => {
              const file = event.currentTarget.files?.[0];
              setPreview(null);
              if (!file) return;
              if (file.size > MODEL_EXCHANGE_BYTES - 1024) { setMessage("文件超过 256 KB"); return; }
              const input = event.currentTarget;
              void file.text().then(value => { if (input.files?.[0] === file) { setContents(value); setMessage(""); } }).catch(() => setMessage("文件读取失败"));
            }} className="text-sm text-[var(--muted-foreground)] file:mr-2 file:rounded-md file:border file:border-[var(--border)] file:bg-[var(--card)] file:px-2 file:py-1" />
          </label>
          <textarea aria-label="模型 JSON 清单" spellCheck={false} rows={5} value={contents} disabled={Boolean(busy || unknownRequest)}
            onChange={event => { setContents(event.target.value); setPreview(null); setMessage(""); }}
            placeholder="也可以粘贴 JSON 模板"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-sm" />
          {message && <p role="alert" className="text-sm text-[var(--muted-foreground)]">{message}</p>}
          {preview && <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--border)]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--card)]"><tr><th className="px-3 py-2">行</th><th className="px-3 py-2">模型与接口</th><th className="px-3 py-2">预检结果</th></tr></thead>
              <tbody>{preview.rows.map(row => <tr key={row.row} className="border-t border-[var(--border)]">
                <td className="px-3 py-2">{row.row}</td>
                <td className="max-w-64 break-words px-3 py-2">{row.name}<span className="block text-[var(--muted-foreground)]">{row.protocol}</span></td>
                <td className={`px-3 py-2 ${row.status === "invalid" ? "text-[var(--destructive)]" : "text-[var(--muted-foreground)]"}`}>{pricingSummary(row)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
          <span className="text-xs text-[var(--muted-foreground)]">{preview ? `${preview.ready} 条可添加` : `每批最多 ${MODEL_EXCHANGE_LIMIT} 条`}</span>
          <div className="flex gap-2">
            {unknownRequest ? <button type="button" onClick={() => void readReceipt()} className={action}>查询原提交</button> : <>
              <button type="button" onClick={() => void submit("preview")} disabled={!contents.trim() || Boolean(busy)} className={action}>{busy === "preview" ? "核对中…" : "预检清单"}</button>
              <button type="button" onClick={() => void submit("stage")} disabled={!preview?.canStage || Boolean(busy)} className={action + " text-[var(--primary)]"}>{busy === "stage" ? "保存中…" : "保存为候选"}</button>
            </>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
