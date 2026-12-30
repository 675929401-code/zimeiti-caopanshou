"use client";

import { useRef, useState } from "react";
import { Download, FileUp } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  MODEL_EXCHANGE_BYTES, MODEL_EXCHANGE_LIMIT, MODEL_EXCHANGE_SCHEMA,
  portableExchangeRow, readModelExchangeManifest, parseModelExchangeRow, type ExchangeType,
} from "@/lib/model-exchange";
import { modelSheetRow, SHEET_HEADERS, type SheetCell } from "@/lib/model-exchange-sheet";
import { readModelIntake, type IntakeNote } from "@/lib/model-intake-sheet";
import { compareCollectedModels } from "@/lib/model-intake-compare";
import { RelayCatalogCheck } from "@/components/admin/relay-catalog-check";
import { readModelWorkbook, writeCompactModelXlsx, writeModelXlsx, MODEL_XLSX_BYTES } from "@/lib/model-exchange-xlsx";
import { modelMutationAttempt, type ModelMutationAttempt } from "@/components/admin/model-mutation-request";
import { formatModelPrice } from "@/lib/model-connection-summary";
import { modelPriceReview } from "@/lib/model-price-review";
import { readCompactModelWorkbook } from "@/lib/model-compact-sheet";

type Row = Record<string, unknown> & { model_type: string };
type PreviewRow = {
  row: number;
  name?: string;
  type?: ExchangeType;
  endpoint?: string;
  protocol?: string;
  status: "ready" | "invalid" | "exists";
  message?: string;
  pricing?: { input?: unknown; output?: unknown; cache?: unknown; margin?: unknown; cost?: unknown; sell?: unknown; unit?: unknown; resolutionPrices?: unknown; resolutionCosts?: unknown; referenceCost?: unknown; referenceSale?: unknown; tokenCosts?: Record<string, number>; tokenSales?: Record<string, number> };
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

function downloadSheet(name: string, rows: SheetCell[][], notes?: IntakeNote[]) {
  const bytes = Uint8Array.from(notes ? writeModelXlsx(rows, notes) : writeCompactModelXlsx(rows));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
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
  const pairs = modelPriceReview(p);
  return <div className="grid gap-1 tabular-nums">{pairs.map(({ label, cost, sale, warning }) => (
    <div key={label} className={warning ? "text-[var(--destructive)]" : undefined}>
      {label} · 成本 ¥{formatModelPrice(cost)} · 售价 ¥{formatModelPrice(sale)} / {label === "参考图" ? "张" : unitNames[String(p.unit)] || String(p.unit)}
      {warning && <strong className="ml-1">{warning}</strong>}
    </div>
  ))}</div>;
}

export function ModelExchangePanel({ token, models, activeType, onClose, onStaged }: Props) {
  const [type, setType] = useState(activeType);
  const [sourceRows, setSourceRows] = useState<number[]>([]);
  const [fileInfo, setFileInfo] = useState("");
  const [videoPricing, setVideoPricing] = useState<Array<{row:number; model:string; unit:string; cost:number}>>([]);
  const [videoSales, setVideoSales] = useState<Record<number,string>>({});
  const compactFile = useRef<{name:string; sheets:NonNullable<ReturnType<typeof readModelWorkbook>["compactSheets"]>} | null>(null);
  const [collectionNotes, setCollectionNotes] = useState<Array<{ row: number; model: string; message: string }>>([]);
  const [sourceId, setSourceId] = useState("");
  const [contents, replaceContents] = useState("");
  const [videoKeys, setVideoKeys] = useState<Record<number, string>>({});
  // Keys never enter a manifest, a worksheet or a new import's row positions.
  function setContents(value: string) {
    replaceContents(value);
    setVideoKeys({});
    attempt.current = null;
  }
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"preview" | "stage" | "file" | "export" | null>(null);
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

  async function exportCurrent() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy("export");
    try {
      const response = await fetch("/api/admin/models?scope=exchange-sheet", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.rows)) throw Error(data.error || "未取得完整模型清单");
      downloadSheet("模型资源池-中转站.xlsx", data.rows);
      setMessage("已导出当前中转站模型，共 " + data.rows.length + " 条。");
    } catch (error) { setMessage(error instanceof Error ? error.message : "导出失败"); }
    finally { inFlight.current = false; setBusy(null); }
  }
  const downloadTemplate = () => {
    const model = models.find(item => item.model_type === type && type + ":" + item.id === sourceId);
    const source = model ? modelSheetRow(type, model) : SHEET_HEADERS.map(() => "");
    const row = source.map((value, index) => [1,2,3,4,5,8,24,25,26,27,28,29,31,32,36].includes(index) ? value : "");
    row[0] = "待补资料";
    row[5] ||= type === "video" ? "视频" : type === "drawing" ? "生成／绘图" : "对话";
    downloadSheet("中转站模型固定模板.xlsx", [row]);
  };
  function showWorkbook(name: string, parsed: ReturnType<typeof readModelIntake>) {
    setCollectionNotes([
      ...parsed.pending.map(item => ({ row: item.row, model: item.name, message: item.fields.join("、") })),
      ...compareCollectedModels(parsed.comparisons, models),
    ]);
    setPreview(null);
    setSourceRows(parsed.sourceRows);
    setContents(parsed.sourceRows.length ? JSON.stringify(parsed.manifest) : "");
    setFileInfo(name + " · " + parsed.sourceRows.length + " 条待导入，" + parsed.archived + " 条仅查阅"
      + (parsed.pending.length ? "，" + parsed.pending.length + " 条待补资料" : "")
      + (parsed.comparisons.length ? "，" + parsed.comparisons.length + " 条已核对变更" : ""));
    if (!parsed.sourceRows.length && !parsed.pending.length && !parsed.comparisons.length) {
      setMessage(parsed.archived ? "表内模型已存在，可从模型卡片编辑。" : "模板可用，请填入模型后上传。");
    }
  }
  async function readFile(file: File) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy("file");
    setPreview(null);
    setContents("");
    setMessage("");
    setFileInfo("");
    setSourceRows([]);
    setCollectionNotes([]);
    setVideoPricing([]);
    setVideoSales({});
    compactFile.current = null;
    try {
      if (/\.xlsx$/i.test(file.name)) {
        if (file.size > MODEL_XLSX_BYTES) throw Error("Excel 表超过 8 MB");
        const book = readModelWorkbook(new Uint8Array(await file.arrayBuffer()));
        if (book.compactSheets) {
          const parsed=readCompactModelWorkbook(book.compactSheets, models);
          compactFile.current = { name:file.name, sheets:book.compactSheets };
          setVideoPricing(parsed.videoPricing);
          showWorkbook(file.name, parsed);
        } else showWorkbook(file.name, readModelIntake(book.models, book.prices));
      } else if (/\.xls$/i.test(file.name)) {
        throw Error("该文件是旧版 .xls 格式，请另存为 .xlsx 后按原列上传。");
      } else if (/\.json$/i.test(file.name)) {
        if (file.size > MODEL_EXCHANGE_BYTES - 1024) throw Error("清单超过 2 MB");
        setContents(await file.text());
        setFileInfo(file.name);
      } else throw Error("请选择 .xlsx 或 .json 文件");
    } catch (error) { setMessage(error instanceof Error ? error.message : "文件读取失败"); }
    finally { inFlight.current = false; setBusy(null); }
  }
  function applyVideoSales() {
    const file = compactFile.current;
    if (!file || inFlight.current) return;
    inFlight.current = true;
    setBusy("file");
    setMessage("");
    try {
      const parsed = readCompactModelWorkbook(file.sheets, models, videoSales);
      if (parsed) showWorkbook(file.name, parsed);
    } catch (error) { setMessage(error instanceof Error ? error.message : "未能更新视频售价"); }
    finally { inFlight.current = false; setBusy(null); }
  }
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
    setSourceRows([]); setFileInfo(""); setCollectionNotes([]);
    setContents(JSON.stringify({ schema: MODEL_EXCHANGE_SCHEMA, models: draft }, null, 2));
    setPreview(null);
    setMessage("请填写两款模型的输入、输出和缓存成本，并核对供应商接口与上下文限制。");
  };
  async function submit(operation: "preview" | "stage") {
    if (inFlight.current || unknownRequest || (operation === "stage" && !preview?.canStage)) return;
    setMessage("");
    let manifest: unknown;
    try {
      if (new TextEncoder().encode(contents).length > MODEL_EXCHANGE_BYTES - 1024) throw new Error("清单超过 2 MB");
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
        body: JSON.stringify(Object.keys(videoKeys).length ? { ...body, videoKeys } : body),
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
      <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--card)] p-6 sm:max-w-4xl">
        <DialogTitle>批量导入与导出</DialogTitle>
        <DialogDescription>生图、视频、对话各一表。视频模板只引用接口配置，预检后逐行填写独立密钥，再次预检。请勿将密钥写进文件。对话成本按每百万 Token 填写。</DialogDescription>
        <div className="mt-2 flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-4">
          <select aria-label="模型类型" value={type} onChange={event => { setType(event.target.value as ExchangeType); setSourceId(""); }} className={action}>
            {Object.entries(kindNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <button type="button" className={action} onClick={() => void exportCurrent()} disabled={Boolean(busy || unknownRequest)}><Download size={15} aria-hidden />导出中转站 Excel</button>
          <select aria-label="模板凭据来源" value={sourceId} onChange={event => setSourceId(event.target.value)} className={action + " min-w-52 max-w-80"}>
            <option value="">{type === "video" ? "选择渠道接口模板" : "模板选择已有渠道凭据"}</option>
            {candidates.map(row => <option key={String(row.credential_source)} value={String(row.credential_source)}>{String(row.name)} · {String(row.protocol_type)}</option>)}
          </select>
          <button type="button" className={action} onClick={downloadTemplate}>下载固定模板</button>
          {secureSource && <button type="button" onClick={loadSecureIntake} disabled={Boolean(busy || unknownRequest)} className={action}>载入 GPT‑6.2 条目</button>}
        </div>
        <RelayCatalogCheck token={token} onDownload={downloadSheet} />
        <div className="grid gap-3">
          <label className="grid gap-1.5 text-sm font-medium">
            <span className="flex items-center gap-1.5"><FileUp size={15} aria-hidden />上传模型清单</span>
            <input type="file" accept=".xlsx,.json" disabled={Boolean(busy || unknownRequest)} onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void readFile(file);
            }} className="text-sm text-[var(--muted-foreground)] file:mr-2 file:rounded-md file:border file:border-[var(--border)] file:bg-[var(--card)] file:px-2 file:py-1" />
          </label>
          {videoPricing.length > 0 && <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
            <p className="text-sm font-medium">补填视频售价</p>
            {videoPricing.map(item => <label key={item.row} className="flex flex-wrap items-center gap-2 text-sm">
              <span>{item.model} · 成本 ¥{formatModelPrice(item.cost)}（{item.unit}）</span>
              <input type="number" min="0" step="any" aria-label={item.model + "售价"} value={videoSales[item.row] ?? ""}
                onChange={event => {
                  setPreview(null);
                  setContents("");
                  setVideoSales(current => ({ ...current, [item.row]: event.target.value }));
                }}
                className="w-32 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1" />
            </label>)}
            <button type="button" className={action} disabled={Boolean(busy)} onClick={() => void applyVideoSales()}>更新视频售价</button>
          </div>}
          {fileInfo && <p role="status" className="text-sm">{fileInfo}</p>}
          {!!collectionNotes.length && <details className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm">
            <summary className="cursor-pointer">待补资料与变更核对（{collectionNotes.length} 条）</summary>
            <ul className="mt-2 max-h-40 space-y-1 overflow-auto">
              {collectionNotes.map(item => <li key={item.row}>第 {item.row} 行 {item.model} · {item.message}</li>)}
            </ul>
          </details>}
          <details><summary className="cursor-pointer text-sm">直接填写 JSON</summary>
          <textarea aria-label="模型 JSON 清单" spellCheck={false} rows={5} value={contents} disabled={Boolean(busy || unknownRequest)}
            onChange={event => { setContents(event.target.value); setSourceRows([]); setFileInfo(""); setCollectionNotes([]); setPreview(null); setMessage(""); }}
            placeholder="也可以粘贴 JSON 模板"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-sm" /></details>
          {message && <p role="alert" className="text-sm text-[var(--muted-foreground)]">{message}</p>}
          {preview && <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--border)]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--card)]"><tr><th className="px-3 py-2">行</th><th className="px-3 py-2">模型与接口</th><th className="px-3 py-2">预检结果</th></tr></thead>
              <tbody>{preview.rows.map(row => <tr key={row.row} className="border-t border-[var(--border)]">
                <td className="px-3 py-2">{sourceRows[row.row - 1] ?? row.row}</td>
                <td className="max-w-64 break-words px-3 py-2">{row.name}<span className="block text-[var(--muted-foreground)]">{row.protocol}</span>
                  {row.type === "video" && row.status !== "exists" && <input type="password" autoComplete="new-password"
                    aria-label={`第 ${sourceRows[row.row - 1] ?? row.row} 行视频专用密钥`} placeholder="本型号独立密钥"
                    className="mt-1 w-full rounded border px-2 py-1" disabled={Boolean(busy || unknownRequest)}
                    value={videoKeys[row.row] ?? ""} onChange={event => {
                      setVideoKeys({ ...videoKeys, [row.row]: event.target.value });
                      setPreview({ ...preview, canStage: false, previewSha256: "" });
                      attempt.current = null;
                      setMessage("密钥已修改，请重新预检。");
                    }} />}
                </td>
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
