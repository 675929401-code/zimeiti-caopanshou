"use client";

import { observeWorkspaceUpdates } from "@/lib/workspace-updates";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { COVER_OUTPUT_SPECS as coverOutputSizes, coverTextRendering, coverGeneratedOverlayPolicy, coverGeneratedOverlayTitleStyle, type CoverCompositionPlan, type CoverTitleStyle as SharedTitleStyle } from "@/lib/cover-composition";
import type { CoverContentAnalysis, CoverPrepareInput, CoverResolution } from "@/lib/cover-workbench-contract";
import type { BenchmarkCoverLayoutPlan } from "@/lib/cover-benchmark-layout";
import { parsePublicImageResolutionPrices } from "@/lib/image-resolution-pricing";
import {
  dedupeCoverHistory, fetchCoverAccountHistory, fetchCoverResultBlob, runCoverGeneration, saveCoverCompositionEdit,
  type CoverGenerationPayload, type CoverGenerationState, type CoverGenerationTask,
} from "@/lib/cover-generation-attempt";
import { COVER_HISTORY_LIFETIME_MS } from "@/lib/cover-history-retention";
import type { WorkbenchIdentity } from "@/lib/workbench-user-storage";
import { chooseCoverFile, coverExportName, writeCoverFile } from "@/lib/cover-file-export";
import { albumFileName, coverAlbumArchive } from "@/lib/cover-album-export";
import type { CoverProductionSettings } from "./cover-workbench-recommendation";
import type { CoverStyleChoice } from "./cover-style-picker";
import { reviewDraftFromAnalysis, type CoverReviewDraft } from "./cover-plan-review";
import { CoverStylePublicCatalogSchema } from "@/lib/cover-style-catalog";

export type CoverOutputRatio = CoverCompositionPlan["aspectRatio"];
export type CoverMaterialRole = "style_reference" | "identity_subject" | "background_canvas";
export type CoverVisualStyle = string;
import { coverMaterialScenario, type CoverCreationScenario } from "@/lib/cover-creation-scenario";
export type { CoverCreationScenario } from "@/lib/cover-creation-scenario";
export type CoverImageMode = "preserve" | "compose";
export const COVER_CREATION_SCENARIOS: Record<CoverCreationScenario, {
  label: string; description: string; textLabel: string; placeholder: string; imagesLabel: string; imagesHint: string; steps: string[];
}> = {
  script: { label: "动画封面", description: "文案拆解，按风格创作", textLabel: "完整口播文案",
    placeholder: "粘贴完整口播。先拆解主体、关系、事件和核心观点，提炼标题与画面方案。你可以修改方案，确认后再生成封面。", imagesLabel: "无需上传图片", imagesHint: "人物、宠物和场景根据文案确定。", steps: ["拆解内容", "编辑确认方案", "生成并保存"] },
  product: { label: "商品封面", description: "提供商品介绍，可结合商品、人物和场景图片制作封面。", textLabel: "商品介绍与制作要求",
    placeholder: "这是什么商品？谁会在什么场景用它？写一个真实卖点。\n例如：单手开盖的随行杯，通勤路上腾不出手。参考 @图1 的杯身，拍出早晨街边的自然光。", imagesLabel: "商品与其他素材", imagesHint: "最多 3 张，可组合商品、人物、场景或参考封面。默认智能合成，也可选择保留原图；无照片时生成商品创意示意图。", steps: ["提炼商品信息与要求", "结合素材制作画面", "自动排版并保存"] },
  reference: { label: "参考封面", description: "添加图片并说明用途，结合新文案制作自定义封面。", textLabel: "文案与制作要求",
    placeholder: "写下新主题，再说图片里想保留什么、改变什么。\n例如：保留 @图1 的人物，借鉴 @图2 的色调，重新设计雨后花店开门的瞬间。", imagesLabel: "图片素材", imagesHint: "添加 1–3 张图片，可组合人物、商品、场景和参考封面。使用 @图编号 说明要求，编号与图片一一对应。", steps: ["解析文案与图片用途", "按要求合成新画面", "自动排版并保存"] },
  background: { label: "原图排版", description: "提供背景图和文案，保留原图，自动提炼标题并排版。", textLabel: "封面文案",
    placeholder: "已有满意的照片或视频截图？上传原图，粘贴文案提炼标题，或在预览区直接填写标题。只排文字，不重画照片。", imagesLabel: "背景图片", imagesHint: "第一张为需要保留的背景图，可再添加最多 2 张参考封面；完整保留原图，不重新生图。", steps: ["提炼封面标题", "分析原图留白", "自动排版并保存"] },
};
export function inferCoverScenario(assets: { role: CoverMaterialRole }[]): CoverCreationScenario {
  return assets.some((asset) => asset.role === "identity_subject") ? "product"
    : assets.some((asset) => asset.role === "background_canvas") ? "background" : assets.length ? "reference" : "script";
}
export function assignCoverScenarioRoles(assets: WorkbenchMaterial[], scenario: CoverCreationScenario): WorkbenchMaterial[] {
  if (scenario === "script") return assets;
  return assets.map((asset, index) => ({ ...asset, role: index === 0 && scenario !== "reference"
    ? scenario === "product" ? "identity_subject" : "background_canvas" : "style_reference" }));
}
export function ensureCoverImageNumbers(assets: WorkbenchMaterial[], start: number): { assets: WorkbenchMaterial[]; next: number } {
  let next = Math.max(start, 1, ...assets.map((asset) => (asset.imageNumber || 0) + 1));
  const numbered = assets.map((asset) => asset.imageNumber ? asset : { ...asset, imageNumber: next++ });
  return { assets: numbered, next };
}
// JSONB does not preserve object-key order. Compare rendering values rather than
// transport serialization so opening an unchanged saved cover never marks it dirty.
export function canonicalCoverValue(value: unknown): string {
  const normalize = (entry: unknown): unknown => Array.isArray(entry) ? entry.map(normalize)
    : entry && typeof entry === "object" ? Object.fromEntries(Object.entries(entry).filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, normalize(item)])) : entry;
  return JSON.stringify(normalize(value));
}
export const coverMaterialLabels: Record<CoverMaterialRole, string> = {
  background_canvas: "保留整张图片", identity_subject: "保留主体外观", style_reference: "参考配色和布局",
};
export { coverOutputSizes };
export type CoverTitleStyle = Required<Omit<SharedTitleStyle, "colorMode">> & Pick<SharedTitleStyle, "colorMode">;
export function isSavedCoverTask(task: CoverGenerationTask | null | undefined): boolean {
  return Boolean(task && ["done", "display_pending"].includes(task.status)
    && task.cloudStored === true && task.assetId && task.historyRecordId);
}
export type WorkbenchRenderPlan = CoverCompositionPlan & {
  planVersion: 2;
  outputSpec: { aspectRatio: CoverOutputRatio; width: number; height: number; format: "png"; fit?: "cover" | "contain" };
  titleStyle: CoverTitleStyle;
};
export interface WorkbenchMaterial {
  id: string; name: string; role: CoverMaterialRole; previewUrl: string; imageNumber?: number;
  status: "uploading" | "ready" | "failed"; assetId?: string; width?: number; height?: number; error?: string;
}
export interface WorkbenchModel {
  id: string; name: string; available: boolean; priceReady: boolean; message: string;
  avatarUrl?: string;
  aspectRatios?: string[];
  referenceSupport: boolean | null; maxReferences: number | null; resolutions: string[]; defaultResolution: string;
  prices: Record<string, number>; price: number | null;
}
type PrepareMaterials = CoverPrepareInput;
type GenerationIdentity = NonNullable<Parameters<typeof runCoverGeneration>[0]["identity"]>;
export interface PreparedCover {
  success?: boolean; operationId: string;
  workflowVersion?: 3; kind?: "analysis" | "confirmation";
  status: "prepared" | "analyzing" | "needs_input" | "plan_ready" | "review_ready" | "confirmed" | "unknown" | "failed";
  analysisHash?: string; confirmationId?: string; originalAnalysisOperationId?: string;
  confirmedPlan?: CoverReviewDraft;
  generationStarted?: boolean;
  analysisBilling?: { creditsCharged?: number; operationId?: string; reusedFromOperationId?: string };
  originalAnalysisBilling?: { operationId?: string; creditsCharged?: number | null; chargedAgain?: false };
  style?: { styleKey?: string; version?: string; displayName?: string; sceneBriefVersion?: 1 };
  materials?: PrepareMaterials; route?: string; sourceAssetId?: string;
  analysis?: CoverContentAnalysis;
  layoutPlan?: BenchmarkCoverLayoutPlan;
  renderPlan?: CoverCompositionPlan; generationInput?: CoverGenerationPayload; task?: CoverGenerationTask;
  generationIdentity?: GenerationIdentity;
  quote?: {
    imageQuoteHash?: string;
    analysis?: { modelId?: string; modelName?: string; amount: number | null; unit: "credits"; policy?: string };
    image?: { modelId?: string; modelName?: string; amount: number | null; unit?: "yuan" | "credits"; resolution?: string; ready: boolean };
  };
  notices?: string[]; error?: string; code?: string; reprepareRequired?: boolean;
  analysisIssue?: { category: string; fieldPath?: string; evidenceId?: string; message: string;
    action: "query_original" | "edit_materials" | "wait_original"; canRecoverFromReceipt: boolean; chargesPreserved: boolean };
}
/** A frozen order is a read-only view, never a new editable/request binding.
 * Do not fill missing fields from today's catalog, price, or browser draft. */
export function coverOriginalOrderDisplay(operation: PreparedCover, candidateTask?: CoverGenerationTask | null) {
  const confirmationId = operation.confirmationId || operation.operationId;
  const task = operation.task || (candidateTask?.prepareOperationId === confirmationId ? candidateTask : null);
  const saved = operation.materials;
  const quote = operation.quote?.image;
  const plan = operation.renderPlan || task?.renderPlan;
  const ratio = saved?.outputRatio || plan?.aspectRatio || task?.ratio;
  const output = ratio ? coverOutputSizes[ratio] : undefined;
  const assets = saved?.assets.map(asset => ({ ...asset })) || [];
  const amount = typeof quote?.amount === "number" && Number.isFinite(quote.amount) ? quote.amount : null;
  const original = operation.route === "original_layout";
  const credits = operation.originalAnalysisBilling?.creditsCharged;
  return {
    confirmationId,
    text: saved?.text || task?.briefText || "",
    title: operation.confirmedPlan?.primaryTitle || plan?.title || task?.title || "",
    subtitle: operation.confirmedPlan?.secondaryTitle || plan?.subtitle || task?.subtitle || "",
    scenario: saved?.contentKind === "product" ? "product" as const : saved?.imageMode === "compose" && assets.length ? "reference" as const : inferCoverScenario(assets),
    assets, styleName: operation.style?.displayName || "原单风格",
    modelId: quote?.modelId || saved?.modelId || task?.publicModelId || "",
    modelName: original ? "保留原图，不调用生图模型" : quote?.modelName?.trim() || "原单模型名称尚未读取",
    resolution: quote?.resolution || saved?.resolution || "",
    ratio, width: plan?.outputSpec?.width || output?.width, height: plan?.outputSpec?.height || output?.height,
    imageFeeText: amount === null ? "原单报价待查询" : quote?.unit === "credits" ? `${amount} 积分` : `¥${amount.toFixed(2)}`,
    analysisFeeText: typeof credits === "number" && credits > 0
      ? `原内容分析已计费 ${credits} 积分；本页仅查询，不重新分析或生图。`
      : "原分析费用记录已保留；本页仅查询，不重新分析或生图。",
    analysisModelName: operation.quote?.analysis?.modelName || "",
    originalLayout: original,
  };
}
interface Snapshot { materials: PrepareMaterials; fingerprint: string; titleRevision: number; titleStyle: CoverTitleStyle; editorRevision?: number }
interface PreparedBinding { result: PreparedCover; snapshot: Snapshot }
interface PendingReference { scenario?: CoverCreationScenario; operationId?: string; clientRequestId: string; phase?: "prepare" | "analysis" | "review" | "confirmation" | "generation"; materialRevision?: number; workflowVersion?: 3 }
interface SelectionGuard { fingerprint?: string; editorRevision?: number; select?: boolean }
interface CoverReviewExecution {
  success?: boolean; confirmationId: string;
  status: "confirmed" | "claimed" | "submitted" | "delivery_pending" | "completed" | "unknown" | "failed";
  task?: CoverGenerationTask; activeAttempt?: { task?: CoverGenerationTask }; canPoll?: boolean;
  error?: string; issue?: { message?: string };
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return { get length() { return values.size; }, clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null, key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key); }, setItem: (key, value) => { values.set(key, String(value)); } };
}
function message(error: unknown, fallback: string) { return error instanceof Error ? error.message : fallback; }
class CoverCatalogReadError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); }
}
type CoverCatalogLoader = { reload: () => Promise<void>; resume: () => void; check: () => void; pause: () => void; dispose: () => void };
/** Retries belong only to these public GETs, never to a workflow or paid request. */
function createCoverCatalogLoader<T>(options: {
  url: string; label: string; revision: { current: number }; isActive: () => boolean; token?: string;
  parse: (value: unknown) => T; onLoading: () => void; onSuccess: (value: T) => void; onError: (text: string) => void;
}): CoverCatalogLoader {
  let disposed = false, retryPending = false, terminal = false, retryStep = 0, lastStarted = -Infinity;
  let tag = "", recheck = false;
  let retryTimer: number | null = null, requestTimer: number | null = null;
  let controller: AbortController | null = null, inFlight: Promise<void> | null = null;
  const clearRetry = () => { if (retryTimer !== null) window.clearTimeout(retryTimer); retryTimer = null; };
  const clearRequestTimer = () => { if (requestTimer !== null) window.clearTimeout(requestTimer); requestTimer = null; };
  const visible = () => document.visibilityState !== "hidden";
  const schedule = () => {
    if (disposed || !options.isActive() || terminal || !retryPending || !visible() || retryTimer !== null) return;
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(retryStep++, 5));
    retryTimer = window.setTimeout(() => { retryTimer = null; void load("retry"); }, delay);
  };
  async function load(source: "manual" | "resume" | "retry" | "watch" = "manual"): Promise<void> {
    if (disposed || !options.isActive()) return;
    if (source !== "manual" && terminal) return;
    if (!visible()) { if (!terminal) retryPending = true; clearRetry(); return; }
    if (inFlight) {
      if (source === "watch") recheck = true;
      return inFlight;
    }
    if (source === "resume" && Date.now() - lastStarted < 1000) { schedule(); return; }
    clearRetry(); retryPending = false; terminal = false;
    if (source === "manual") retryStep = 0;
    const revision = ++options.revision.current, requestController = new AbortController();
    controller = requestController; lastStarted = Date.now();
    let timedOut = false;
    const previous = source === "resume" || source === "watch" ? tag : "";
    if (!previous) { tag = ""; options.onLoading(); }
    requestTimer = window.setTimeout(() => { timedOut = true; requestController.abort(); }, 12_000);
    const current = () => !disposed && options.isActive() && revision === options.revision.current;
    inFlight = (async () => {
      try {
        const response = await fetch(options.url, { method: "GET", cache: "no-store", signal: requestController.signal,
          headers: {
            ...(options.token ? { Authorization: "Bearer " + options.token } : {}),
            ...(previous ? { "If-None-Match": previous } : {}),
          },
        });
        if (response.status === 304 && previous) return;
        let data: unknown = null;
        try { data = await response.json(); }
        catch { if (requestController.signal.aborted) throw new TypeError("catalog read interrupted"); }
        if (!response.ok) {
          const retryable = [408, 425, 429].includes(response.status) || response.status >= 500;
          const publicError = isRecord(data) && typeof data.error === "string" && /[\u4e00-\u9fff]/u.test(data.error) ? data.error.slice(0, 240) : "";
          throw new CoverCatalogReadError(response.status === 401 || response.status === 403
            ? `${options.label}读取权限已失效，请重新登录后点击重新读取。`
            : publicError || `${options.label}${retryable ? "服务暂时不可用" : "暂时无法读取，请点击重新读取"}。`, retryable);
        }
        let parsed: T;
        try { parsed = options.parse(data); }
        catch { throw new CoverCatalogReadError(`${options.label}数据格式暂不可用，请点击重新读取或联系管理员。`, false); }
        if (!current()) return;
        tag = response.headers?.get("etag") ?? "";
        retryStep = 0; options.onSuccess(parsed);
      } catch (cause) {
        if (!current() || requestController.signal.aborted && !timedOut) return;
        tag = "";
        const retryable = timedOut || cause instanceof TypeError || cause instanceof CoverCatalogReadError && cause.retryable;
        const detail = cause instanceof CoverCatalogReadError ? cause.message : `${options.label}${timedOut ? "读取超时" : "暂时无法连接服务"}。`;
        options.onError(retryable ? `${detail}页面会自动重试，也可点击重新读取。` : detail);
        retryPending = retryable; terminal = !retryable;
      } finally {
        clearRequestTimer();
        if (controller === requestController) controller = null;
        inFlight = null;
        if (recheck && current()) { recheck = false; void load("watch"); }
        else schedule();
      }
    })();
    return inFlight;
  }
  return {
    check: () => { void load("watch"); },
    reload: () => load(), resume: () => { if (visible()) void load("resume"); },
    pause: () => { clearRetry(); recheck = false; if (controller) { retryPending = true; options.revision.current++; controller.abort(); } },
    dispose: () => { disposed = true; clearRetry(); clearRequestTimer(); options.revision.current++; controller?.abort(); },
  };
}
function uuid() { return crypto.randomUUID(); }
function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function parseModels(value: unknown): WorkbenchModel[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id.startsWith("pm_") || typeof item.displayName !== "string") return [];
    const caps = isRecord(item.capabilities) ? item.capabilities : {};
    const prices = parsePublicImageResolutionPrices(caps.resolutionPrices);
    return [{ id: item.id, name: [item.displayName, item.variantLabel].filter((part) => typeof part === "string" && part).join(" "),
      avatarUrl: typeof item.avatarUrl === "string" ? item.avatarUrl : undefined,
      available: caps.available === true && caps.generationReady !== false && caps.protocolBindingReady !== false,
      priceReady: caps.priceReady === true,
      message: typeof caps.availabilityMessage === "string" ? caps.availabilityMessage : typeof caps.readinessMessage === "string" ? caps.readinessMessage : "",
      aspectRatios: Array.isArray(caps.aspectRatios) ? caps.aspectRatios.filter((entry): entry is string => typeof entry === "string") : [],
      referenceSupport: typeof caps.supportsReferenceInput === "boolean" ? caps.supportsReferenceInput : null,
      maxReferences: typeof caps.maxReferenceImages === "number" ? caps.maxReferenceImages : null,
      resolutions: Array.isArray(caps.resolutionOptions) ? caps.resolutionOptions.filter((entry): entry is string => ["1K", "2K", "4K"].includes(String(entry))) : [],
      defaultResolution: typeof caps.defaultResolution === "string" ? caps.defaultResolution : "2K", prices,
      price: typeof item.publicPrice === "number" && Number.isFinite(item.publicPrice) && item.publicPrice >= 0 ? item.publicPrice : null }];
  });
}

function readScenarioReceipt(baseKey: string, scenario: CoverCreationScenario): PendingReference | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(baseKey + ":" + scenario) || "null");
    if (!isRecord(saved) || typeof saved.clientRequestId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/u.test(saved.clientRequestId)
        || (saved.operationId !== undefined && (typeof saved.operationId !== "string" || !/^[a-f0-9-]{36}$/iu.test(saved.operationId)))) return null;
    const phase = ["prepare", "generation", "review", "confirmation"].includes(String(saved.phase)) ? saved.phase as PendingReference["phase"] : "analysis";
    if (saved.scenario !== undefined && saved.scenario !== scenario) return null;
    return { clientRequestId: saved.clientRequestId, phase, ...(saved.scenario === scenario ? { scenario } : {}), ...(saved.workflowVersion === 3 ? { workflowVersion: 3 } : {}),
      ...(typeof saved.operationId === "string" ? { operationId: saved.operationId } : {}),
      ...(typeof saved.materialRevision === "number" && Number.isSafeInteger(saved.materialRevision) ? { materialRevision: saved.materialRevision } : {}) };
  } catch { return null; }
}

function isUnresolvedReceipt(receipt: PendingReference | null) {
  return Boolean(receipt && receipt.phase !== "prepare" && receipt.phase !== "review");
}

export function useCoverWorkbench(identity: WorkbenchIdentity, mainWorkspace = false) {
  const [text, setText] = useState("");
  const [scenario, setScenarioState] = useState<CoverCreationScenario>("script");
  const [imageMode, setImageModeState] = useState<CoverImageMode>("preserve");
  const [preserveLegacyContentKind, setPreserveLegacyContentKind] = useState(false);
  const [storedMaterials, setMaterials] = useState<WorkbenchMaterial[]>([]);
  const materials = useMemo(() => scenario === "script" ? [] : storedMaterials, [scenario, storedMaterials]);
  const [styleKey, setStyleKey] = useState<CoverVisualStyle>("cartoon");
  const [ratio, setRatio] = useState<CoverOutputRatio>("3:4");
  const [pairStep, setPairStep] = useState<0 | 1 | 2>(0);
  const [modelId, setModelId] = useState("");
  const [resolution, setResolution] = useState<CoverResolution>("2K");
  const [models, setModels] = useState<WorkbenchModel[]>([]);
  const [modelsState, setModelsState] = useState<"loading" | "ready" | "error">("loading");
  const [modelsError, setModelsError] = useState("");
  const [styleChoices, setStyleChoices] = useState<CoverStyleChoice[]>([]);
  const [stylesLoading, setStylesLoading] = useState(true);
  const [stylesError, setStylesError] = useState("");
  const modelLoadRevision = useRef(0);
  const styleLoadRevision = useRef(0);
  const modelCatalogLoader = useRef<CoverCatalogLoader | null>(null);
  const styleCatalogLoader = useRef<CoverCatalogLoader | null>(null);
  const [title, setTitle] = useState("");
  const [manualTitle, setManualTitle] = useState(false);
  const [titleStyle, setTitleStyle] = useState<CoverTitleStyle>({ x: .08, y: .07, width: .84, scale: 1, color: "#583A27", colorMode: "palette" });
  const [materialRevision, setMaterialRevision] = useState(1);
  const [binding, setBinding] = useState<PreparedBinding | null>(null);
  const [reviewDraft, setReviewDraft] = useState<CoverReviewDraft | null>(null);
  const [confirmed, setConfirmed] = useState<PreparedCover | null>(null);
  const confirmationRequest = useRef<{ hash: string; key: string } | null>(null);
  const [analysisBinding, setAnalysisBinding] = useState<{ fingerprint: string; analysis: CoverContentAnalysis; layoutPlan?: BenchmarkCoverLayoutPlan } | null>(null);
  const [busy, setBusy] = useState<"preparing" | "analyzing" | "generating" | "rendering" | "downloading" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [pending, setPending] = useState<PendingReference | null>(null);
  const [recoverable, setRecoverable] = useState<PreparedCover | null>(null);
  const [recoveryIssue, setRecoveryIssue] = useState<PreparedCover["analysisIssue"] | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [results, setResults] = useState<CoverGenerationTask[]>([]);
  const [draftSelection, setSelected] = useState<CoverGenerationTask | null>(null);
  const [historyPreview, setHistoryPreview] = useState<CoverGenerationTask | null>(null);
  const selected = historyPreview ?? draftSelection;
  const [automaticLayoutTaskId, setAutomaticLayoutTaskId] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [estimate, setEstimate] = useState<{ key: string; quote?: PreparedCover["quote"]; error?: string }>();
  const [quoteRevision, retryEstimate] = useState(0);
  const [savePrompt, setSavePrompt] = useState<{ filename: string; decide: (allow: boolean) => void } | null>(null);
  const [exportStatus, setExportStatus] = useState<{ message: string; error?: boolean } | null>(null);
  const fileTransfer = useRef<AbortController | null>(null);
  useEffect(() => () => fileTransfer.current?.abort(), [identity.token]);
  useEffect(() => {
    if (!exportStatus || busy || exportStatus.error) return;
    const timer = window.setTimeout(() => setExportStatus(null), 5500);
    return () => window.clearTimeout(timer);
  }, [busy, exportStatus]);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyNext, setHistoryNext] = useState<number | null>(null);
  const historyRequest = useRef(0);
  const historyAsOf = useRef<string | undefined>(undefined);
  const serverClockOffset = useRef(0);
  const [previewImage, setPreviewImage] = useState<{ id: string; assetId?: string; url: string } | null>(null);
  const previewUrl = previewImage && previewImage.id === selected?.id && previewImage.assetId === selected.assetId ? previewImage.url : "";
  const previewFormat = useRef<{ task: CoverGenerationTask; mime: string } | null>(null);
  const [backgroundUrl, setBackgroundUrl] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [renderedPreviewUrl, setRenderedPreviewUrl] = useState("");
  const [renderedPreviewStamp, setRenderedPreviewStamp] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [renderedPreviewError, setRenderedPreviewError] = useState("");
  const previewRevision = useRef(0);
  const storage = useRef(memoryStorage());
  const active = useRef(true);
  const owner = useRef(identity.userId + "\0" + identity.token);
  const titleRevision = useRef(0);
  const titleStyleTouched = useRef(false);
  const editorRevision = useRef(0);
  const manualTitleRef = useRef(false);
  const urls = useRef(new Set<string>());
  const requestGate = useRef(false);
  const scenarioDrafts = useRef(new Map<CoverCreationScenario, ReturnType<typeof captureDraft>>());
  const previousDrafts = useRef(new Map<CoverCreationScenario, ReturnType<typeof captureDraft>>());
  const uploadBatchActive = useRef(false);
  const nextImageNumber = useRef(1);
  const submissionBindings = useRef(new Map<string, string>());
  const currentRequest = useRef<{ fingerprint: string; clientRequestId: string } | null>(null);
  const sessionKey = `cover-workbench-operation-v2:${identity.userId}`;
  const draftKey = `cover-workbench-draft-v2:${identity.userId}`;
  const customComposition = (scenario === "product" || scenario === "reference") && imageMode === "compose";
  const editorInputs = useMemo(() => ({ text, assets: materials.map(({ assetId, role, imageNumber }) => ({ assetId, role, ...(imageNumber ? { imageNumber } : {}) })), styleKey, ratio, modelId, resolution,
    ...(customComposition && materials.length ? { imageMode: "compose" } : {}), ...(scenario === "product" && !preserveLegacyContentKind ? { contentKind: "product" } : {}),
    ...(manualTitle ? { manualTitle: title } : {}) }), [text, materials, styleKey, ratio, modelId, resolution, manualTitle, title, scenario, customComposition, preserveLegacyContentKind]);
  const fingerprint = useMemo(() => canonicalCoverValue(editorInputs), [editorInputs]);
  const fingerprintRef = useRef(fingerprint);
  useLayoutEffect(() => {
    owner.current = identity.userId + "\0" + identity.token;
    manualTitleRef.current = manualTitle;
    fingerprintRef.current = fingerprint;
  }, [identity.userId, identity.token, manualTitle, fingerprint]);
  const activeModel = models.find((item) => item.id === modelId);
  const originalMaterial = materials.find((item) => item.role === "background_canvas")
    ?? materials.find((item) => item.role === "identity_subject");
  const originalLayout = scenario === "background" || !customComposition && Boolean(originalMaterial);
  const referenceCount = customComposition ? materials.length : materials.filter((item) => item.role === "style_reference").length;
  const freshBinding = binding?.snapshot.fingerprint === fingerprint ? binding : null;
  const originalOrderDisplay = confirmed && (uncertain || !freshBinding) ? coverOriginalOrderDisplay(confirmed, selected) : null;
  const selectedAnalysisFingerprint = selected ? submissionBindings.current.get(selected.id)
    || submissionBindings.current.get(selected.prepareOperationId || "") : undefined;
  const visibleAnalysisBinding = analysisBinding && (analysisBinding.fingerprint === fingerprint
    || selectedAnalysisFingerprint === analysisBinding.fingerprint) ? analysisBinding : null;
  const nativeSelected = Boolean(selected?.renderPlan && coverTextRendering(selected.renderPlan).mode === "native");
  const editableSelected = Boolean(!historyPreview && !originalOrderDisplay && selected?.backgroundAssetId && selected.renderPlan && (selected.renderPlan as { planVersion?: number }).planVersion === 2 && !nativeSelected);
  const canApplyAutomaticLayout = Boolean(editableSelected && isSavedCoverTask(selected) && selected?.imageOrigin === "generated"
    && !selected.renderPlan?.originalLayout && ["upload", "template"].includes(selected.renderPlan?.materialSourceId || ""));
  const generatedOverlayLayout = selected?.renderPlan?.generatedOverlayLayout
    || (selected && automaticLayoutTaskId === selected.id ? coverGeneratedOverlayPolicy() : undefined);
  const outputSpec = { aspectRatio: ratio, ...coverOutputSizes[ratio], format: "png" as const,
    ...(generatedOverlayLayout ? { fit: "contain" as const } : selected ? selected.renderPlan?.outputSpec?.fit ? { fit: selected.renderPlan.outputSpec.fit } : {}
      : originalLayout ? { fit: "contain" as const } : {}) };
  const plan: WorkbenchRenderPlan = { ...(selected?.renderPlan || {}), title, subtitle: selected?.renderPlan?.subtitle || "", aspectRatio: ratio,
    layoutTemplateId: selected?.renderPlan?.layoutTemplateId || "gaoding-teacher-interview",
    animationStyleId: selected?.renderPlan?.animationStyleId || "pet-3d", coverModeId: styleKey,
    materialSourceId: selected?.renderPlan?.materialSourceId || (materials.length ? "upload" : "text"),
    subjectModeId: selected?.renderPlan?.subjectModeId || (materials.some((item) => item.role === "identity_subject") ? "product" : "semantic"),
    planVersion: 2, outputSpec, titleStyle: generatedOverlayLayout ? coverGeneratedOverlayTitleStyle() : titleStyle,
    ...(generatedOverlayLayout ? { generatedOverlayLayout } : {}) };
  const dirty = editableSelected && canonicalCoverValue(plan) !== canonicalCoverValue(selected?.renderPlan);
  const previewSourceAssetId = editableSelected ? selected?.backgroundAssetId : !selected && originalLayout ? originalMaterial?.assetId : undefined;
  const previewPlanFingerprint = canonicalCoverValue(plan);
  const requestedPreviewStamp = previewSourceAssetId ? `${previewSourceAssetId}\0${previewPlanFingerprint}` : "";
  const currentRenderedPreviewUrl = requestedPreviewStamp && renderedPreviewStamp === requestedPreviewStamp ? renderedPreviewUrl : "";
  const bump = () => { setMaterialRevision((value) => value + 1); setPreserveLegacyContentKind(false); editorRevision.current += 1; setError(""); };
  const ownedUrl = useCallback((blob: Blob) => { const url = URL.createObjectURL(blob); urls.current.add(url); return url; }, []);
  const currentOwner = () => active.current && owner.current === identity.userId + "\0" + identity.token;
  const authFetch = useCallback(async (assetId: string, signal?: AbortSignal) => {
    const response = await fetch(`/api/storage/files/${encodeURIComponent(assetId)}/content`, { headers: { Authorization: `Bearer ${identity.token}` }, cache: "no-store", signal });
    if (!response.ok) throw new Error("图片暂时无法读取，请重新载入");
    const blob = await response.blob();
    if (!/^image\/(png|jpeg|webp)$/u.test(blob.type) || !blob.size || blob.size > 30 * 1024 * 1024) throw new Error("图片格式或大小不符合预览要求");
    return blob;
  }, [identity.token]);
  const persistPending = (next: PendingReference | null) => {
    if (!currentOwner()) return;
    const scoped = next ? { ...next, scenario } : null;
    setPending(scoped);
    try { const key = sessionKey + ":" + scenario; if (scoped) localStorage.setItem(key, JSON.stringify(scoped)); else localStorage.removeItem(key); } catch { /* Server operations remain authoritative. */ }
  };
  useEffect(() => {
    active.current = true;
    const ownedUrls = urls.current;
    return () => { active.current = false; for (const url of ownedUrls) URL.revokeObjectURL(url); ownedUrls.clear(); };
  }, [identity.userId]);
  useEffect(() => {
    // Migrate the last operation pointer only. Editor contents live for this page visit.
    try {
      const legacy = localStorage.getItem(sessionKey);
      if (legacy) {
        let ownerMode: CoverCreationScenario = "script";
        try {
          const old = JSON.parse(localStorage.getItem(draftKey) || "null");
          if (old?.userId === identity.userId && Object.hasOwn(COVER_CREATION_SCENARIOS, old.scenario)) ownerMode = old.scenario;
        } catch { /* Older receipts may have no draft. */ }
        const target = sessionKey + ":" + ownerMode;
        if (!localStorage.getItem(target)) localStorage.setItem(target, legacy);
        localStorage.removeItem(sessionKey);
      }
      localStorage.removeItem(draftKey);
    } catch { /* Storage can be disabled. */ }
    const receipt = readScenarioReceipt(sessionKey, "script");
    setPending(receipt);
    setUncertain(isUnresolvedReceipt(receipt));
    setDraftReady(true);
  }, [sessionKey, draftKey, identity.userId]);
  useEffect(() => { if (binding && binding.snapshot.fingerprint !== fingerprint) { setBinding(null); setReviewDraft(null); setConfirmed(null); } }, [binding, fingerprint]);

  const reloadModels = useCallback(async () => { await modelCatalogLoader.current?.reload(); }, []);
  const reloadStyles = useCallback(async () => { await styleCatalogLoader.current?.reload(); }, []);
  useEffect(() => {
    const modelsLoader = createCoverCatalogLoader({
      url: "/api/cover-models?surface=cover-studio", token: identity.token, label: "图片模型目录", revision: modelLoadRevision, isActive: () => active.current,
      parse: (data) => { if (!isRecord(data) || !Array.isArray(data.models)) throw new Error("invalid models"); return parseModels(data.models); },
      onLoading: () => { setModelsState("loading"); setModelsError(""); },
      onSuccess: (next) => { setModels(next); setModelsState("ready"); setModelId(previous => previous || next[0]?.id || ""); },
      onError: (text) => { setModelsState("error"); setModelsError(text); },
    });
    const stylesLoader = createCoverCatalogLoader({
      url: "/api/cover-styles", label: "画面风格目录", revision: styleLoadRevision, isActive: () => active.current,
      parse: (data) => CoverStylePublicCatalogSchema.parse(data).styles,
      onLoading: () => { setStylesLoading(true); setStylesError(""); },
      onSuccess: (next) => { setStyleChoices(next); setStylesLoading(false); },
      onError: (text) => { setStylesError(text); setStylesLoading(false); },
    });
    modelCatalogLoader.current = modelsLoader; styleCatalogLoader.current = stylesLoader;
    void modelsLoader.reload(); void stylesLoader.reload();
    const stopModels = observeWorkspaceUpdates("image", modelsLoader.check, 60_000, false);
    const stopStyles = observeWorkspaceUpdates("cover-styles", stylesLoader.check, 60_000, false);
    const refresh = () => { modelsLoader.resume(); stylesLoader.resume(); };
    const visibility = () => { if (document.visibilityState === "hidden") { modelsLoader.pause(); stylesLoader.pause(); } else refresh(); };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("focus", refresh); window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", visibility);
      stopModels(); stopStyles();
      modelsLoader.dispose(); stylesLoader.dispose();
      if (modelCatalogLoader.current === modelsLoader) modelCatalogLoader.current = null;
      if (styleCatalogLoader.current === stylesLoader) styleCatalogLoader.current = null;
    };
  }, [identity.token, identity.userId]);
  const refreshHistory = useCallback(async (page = 1) => {
    const request = ++historyRequest.current;
    setHistoryBusy(true); setHistoryError("");
    try {
      // The account cursor can contain entire pages belonging to other modes.
      // Keep a stable snapshot and advance past those pages before showing empty.
      const loaded: CoverGenerationTask[] = [];
      let cursor: number | null = page;
      while (cursor !== null) {
        const next = await fetchCoverAccountHistory(identity.token, cursor, undefined, fetch, historyAsOf.current, mainWorkspace ? scenario : undefined);
        if (!active.current || request !== historyRequest.current) return;
        if (cursor === 1 && next.asOf) {
          historyAsOf.current = next.asOf;
          serverClockOffset.current = Date.parse(next.asOf) - Date.now();
        }
        const rows = mainWorkspace ? next.records.filter(item => item.creationScenario === scenario) : next.records;
        loaded.push(...rows);
        cursor = next.nextPage;
        if (!mainWorkspace || rows.some(isSavedCoverTask)) break;
      }
      setResults(previous => dedupeCoverHistory(page === 1 ? loaded : [...previous, ...loaded]));
      setHistoryNext(cursor);
    } catch (cause) { if (active.current && request === historyRequest.current) setHistoryError(message(cause, "历史作品暂时无法读取")); }
    finally { if (active.current && request === historyRequest.current) setHistoryBusy(false); }
  }, [identity.token, mainWorkspace, scenario]);
  useEffect(() => {
    void refreshHistory();
    return () => { historyRequest.current += 1; };
  }, [refreshHistory]);
  useEffect(() => {
    const expiry = (task: CoverGenerationTask) => Date.parse(task.createdAt) + COVER_HISTORY_LIFETIME_MS;
    const nearest = Math.min(...results.filter(isSavedCoverTask).map(expiry));
    if (!Number.isFinite(nearest)) return;
    function prune() {
      const now = Date.now() + serverClockOffset.current;
      setResults(current => current.some(task => isSavedCoverTask(task) && expiry(task) <= now)
        ? current.filter(task => !isSavedCoverTask(task) || expiry(task) > now) : current);
      setSelected(current => current && isSavedCoverTask(current) && expiry(current) <= now ? null : current);
      setHistoryPreview(current => current && expiry(current) <= now ? null : current);
    }
    const timer = window.setTimeout(prune, Math.max(0, nearest - Date.now() - serverClockOffset.current + 1));
    document.addEventListener("visibilitychange", prune);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", prune); };
  }, [results]);
  useEffect(() => {
    if (!selected || !["done", "display_pending"].includes(selected.status)) { setPreviewImage(null); return; }
    let cancelled = false;
    let objectUrl = "";
    const ownedUrls = urls.current;
    setPreviewError(""); setPreviewImage(null);
    void fetchCoverResultBlob(selected, identity.token).then((blob) => {
      if (!cancelled && currentOwner()) {
        previewFormat.current = { task: selected, mime: blob.type.split(";")[0] };
        objectUrl = ownedUrl(blob);
        setPreviewImage({ id: selected.id, assetId: selected.assetId, url: objectUrl });
      }
    }).catch((cause) => { if (!cancelled && currentOwner()) setPreviewError(message(cause, "封面预览暂时无法读取")); });
    return () => { cancelled = true; if (objectUrl) { URL.revokeObjectURL(objectUrl); ownedUrls.delete(objectUrl); } };
  // The account component remounts on user changes; token changes cancel the pending read.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, selected?.assetId, identity.token, ownedUrl]);
  useEffect(() => {
    setBackgroundUrl("");
    if (!selected?.backgroundAssetId || !editableSelected) return;
    const controller = new AbortController();
    let objectUrl = "";
    const ownedUrls = urls.current;
    void authFetch(selected.backgroundAssetId, controller.signal).then((blob) => {
      if (!controller.signal.aborted && currentOwner()) { objectUrl = ownedUrl(blob); setBackgroundUrl(objectUrl); }
    }).catch(() => { /* Keep the saved final image usable when its editing source cannot be read. */ });
    return () => { controller.abort(); if (objectUrl) { URL.revokeObjectURL(objectUrl); ownedUrls.delete(objectUrl); } };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.backgroundAssetId, editableSelected, authFetch, ownedUrl]);
  useEffect(() => {
    const revision = ++previewRevision.current;
    setRenderedPreviewUrl(""); setRenderedPreviewStamp(""); setRenderedPreviewError("");
    if (!previewSourceAssetId || !plan.title.trim() || selected && !dirty) { setPreviewBusy(false); return; }
    const controller = new AbortController();
    let objectUrl = "";
    const ownedUrls = urls.current;
    setPreviewBusy(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch("/api/cover/preview", { method: "POST", signal: controller.signal,
            headers: { Authorization: `Bearer ${identity.token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ sourceAssetId: previewSourceAssetId, plan: JSON.parse(previewPlanFingerprint) }) });
          if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error || "当前排版预览暂未完成，请稍后重试。"); }
          const blob = await response.blob();
          if (blob.type !== "image/png" || !blob.size || blob.size > 30 * 1024 * 1024) throw new Error("排版预览没有返回有效图片。");
          if (controller.signal.aborted || revision !== previewRevision.current || !currentOwner()) return;
          objectUrl = ownedUrl(blob); setRenderedPreviewUrl(objectUrl); setRenderedPreviewStamp(`${previewSourceAssetId}\0${previewPlanFingerprint}`);
        } catch (cause) {
          if (!controller.signal.aborted && revision === previewRevision.current && currentOwner()) setRenderedPreviewError(message(cause, "排版预览暂时无法更新。"));
        } finally { if (!controller.signal.aborted && revision === previewRevision.current && currentOwner()) setPreviewBusy(false); }
      })();
    }, 450);
    return () => { window.clearTimeout(timer); controller.abort(); if (objectUrl) { URL.revokeObjectURL(objectUrl); ownedUrls.delete(objectUrl); } };
  // The fingerprint contains every rendering field; unrelated task state must not restart the preview.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewSourceAssetId, previewPlanFingerprint, identity.token, dirty, ownedUrl]);

  async function addFiles(files: FileList | File[]) {
    if (scenario === "script") { setNotice("口播生成无需图片；如需使用图片，请先选择对应的制作方式。"); return; }
    if (busy || uncertain || requestGate.current) return;
    if (!draftReady) { setNotice("正在打开编辑器。"); return; }
    if (uploadBatchActive.current) { setNotice("图片正在上传，请完成后再添加图片。"); return; }
    const available = 3 - materials.length;
    if (available <= 0) { setError("最多添加 3 张图片，请先移除不需要的图片。"); return; }
    const chosen = Array.from(files).slice(0, available);
    if (Array.from(files).length > available) setNotice(`本次最多还能添加 ${available} 张图片，其他图片未添加。`);
    const accepted = chosen.filter((file) => ["image/png", "image/jpeg", "image/webp"].includes(file.type) && file.size > 0 && file.size <= 5 * 1024 * 1024);
    if (accepted.length !== chosen.length) setError("图片须为 PNG、JPEG 或 WebP 格式，且单张不超过 5MB。");
    const additions: WorkbenchMaterial[] = accepted.map((file, index) => ({ id: uuid(), name: file.name,
      role: materials.length + index === 0 && scenario !== "reference" ? scenario === "product" ? "identity_subject" : "background_canvas" : "style_reference",
      imageNumber: nextImageNumber.current++, previewUrl: ownedUrl(file), status: "uploading" }));
    uploadBatchActive.current = true;
    if (additions.length) setSelected(null);
    setMaterials((previous) => [...previous, ...additions]); bump();
    try { await Promise.all(additions.map(async (asset, index) => {
      try {
        const form = new FormData(); form.set("file", accepted[index]); form.set("role", asset.role);
        const response = await fetch("/api/cover/materials", { method: "POST", headers: { Authorization: `Bearer ${identity.token}` }, body: form });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.success !== true || typeof data.assetId !== "string") throw new Error(data.error || "图片上传未完成，请移除后重新添加");
        if (currentOwner()) setMaterials((previous) => previous.map((item) => item.id === asset.id ? { ...item, status: "ready", assetId: data.assetId, width: data.width, height: data.height } : item));
      } catch (cause) { if (currentOwner()) setMaterials((previous) => previous.map((item) => item.id === asset.id ? { ...item, status: "failed", error: message(cause, "图片上传失败") } : item)); }
    })); } finally { uploadBatchActive.current = false; }
  }
  function removeMaterial(id: string) {
    setMaterials((previous) => {
      const asset = previous.find((item) => item.id === id);
      if (asset) { URL.revokeObjectURL(asset.previewUrl); urls.current.delete(asset.previewUrl); }
      const remaining = previous.filter((item) => item.id !== id);
      return customComposition ? remaining : assignCoverScenarioRoles(remaining, scenario);
    }); bump();
  }
  function changeRole(id: string, role: CoverMaterialRole) {
    if (busy || uncertain || uploadBatchActive.current || !customComposition || !Object.hasOwn(coverMaterialLabels, role)) return;
    if (role !== "style_reference") setSelected(null);
    setMaterials((previous) => previous.map((item) => item.id === id ? { ...item, role } : item)); bump();
  }
  function captureDraft() {
    return { text, storedMaterials, title, manualTitle, titleStyle, materialRevision, styleKey, ratio, modelId, resolution,
      imageMode, preserveLegacyContentKind, binding, analysisBinding, reviewDraft, confirmed, recoverable, recoveryIssue,
      selected: draftSelection, automaticLayoutTaskId, error, notice, titleTouched: titleStyleTouched.current, titleRevision: titleRevision.current,
      nextImageNumber: nextImageNumber.current, request: currentRequest.current, confirmation: confirmationRequest.current,
      pending, uncertain };
  }

  function setScenario(next: CoverCreationScenario) {
    if (next === scenario || !Object.hasOwn(COVER_CREATION_SCENARIOS, next) || busy || uploadBatchActive.current || requestGate.current || !draftReady) return;
    setHistoryPreview(null);
    scenarioDrafts.current.set(scenario, captureDraft());
    const draft = scenarioDrafts.current.get(next);
    historyRequest.current += 1;
    setHistoryNext(null); setHistoryError(""); setHistoryBusy(false); setResults([]);
    restoreDraft(next, draft);
  }
  function restoreDraft(next: CoverCreationScenario, draft?: ReturnType<typeof captureDraft>) {
    const receipt = draft ? draft.pending : readScenarioReceipt(sessionKey, next);
    setScenarioState(next);
    setText(draft?.text ?? ""); setMaterials(draft?.storedMaterials ?? []);
    setTitle(draft?.title ?? ""); setManualTitle(draft?.manualTitle ?? false);
    manualTitleRef.current = draft?.manualTitle ?? false;
    setTitleStyle(draft?.titleStyle ?? { x: .08, y: .07, width: .84, scale: 1, color: "#583A27", colorMode: next === "script" ? "palette" : "single" });
    titleStyleTouched.current = draft?.titleTouched ?? false;
    titleRevision.current = draft?.titleRevision ?? 0;
    setStyleKey(draft?.styleKey ?? "cartoon"); setRatio(draft?.ratio ?? "3:4");
    setModelId(draft?.modelId || models[0]?.id || ""); setResolution(draft?.resolution ?? "2K");
    setMaterialRevision(draft?.materialRevision ?? 1);
    setImageModeState(draft?.imageMode ?? (next === "product" || next === "reference" ? "compose" : "preserve"));
    setPreserveLegacyContentKind(draft?.preserveLegacyContentKind ?? false);
    nextImageNumber.current = draft?.nextImageNumber ?? 1;
    currentRequest.current = draft?.request ?? null; confirmationRequest.current = draft?.confirmation ?? null;
    setBinding(draft?.binding ?? null); setAnalysisBinding(draft?.analysisBinding ?? null);
    setReviewDraft(draft?.reviewDraft ?? null); setConfirmed(draft?.confirmed ?? null);
    setRecoverable(draft?.recoverable ?? null); setRecoveryIssue(draft?.recoveryIssue ?? null);
    setPending(receipt); setUncertain(draft?.uncertain ?? isUnresolvedReceipt(receipt));
    setSelected(draft?.selected ?? null); setAutomaticLayoutTaskId(draft?.automaticLayoutTaskId ?? "");
    setNotice(draft?.notice ?? ""); setError(draft?.error ?? ""); setPreviewError("");
    editorRevision.current += 1;
  }
  function setImageMode(next: CoverImageMode) {
    if (!["compose", "preserve"].includes(next) || next === imageMode || !["product", "reference"].includes(scenario)
      || busy || uncertain || uploadBatchActive.current || requestGate.current) return;
    setImageModeState(next); setSelected(null); setBinding(null); setAnalysisBinding(null); currentRequest.current = null;
    if (next === "preserve") setMaterials((previous) => assignCoverScenarioRoles(previous, scenario));
    else { const numbered = ensureCoverImageNumbers(storedMaterials, nextImageNumber.current); setMaterials(numbered.assets); nextImageNumber.current = numbered.next; }
    bump(); setNotice(next === "compose" ? "将结合图片编号、素材与文案要求生成新画面，再自动完成标题排版。" : "保留整张原图，自动提炼标题并排版。");
  }
  function changeTitle(value: string) {
    if (nativeSelected) { setNotice("这张封面的文字已融入图片。请制作下一张并指定新标题，系统会重新确认费用。"); return; }
    setTitle(value); setManualTitle(Boolean(value.trim())); manualTitleRef.current = Boolean(value.trim()); titleRevision.current += 1; bump();
  }
  function changeTitleStyle(patch: Partial<CoverTitleStyle>) {
    if (nativeSelected || generatedOverlayLayout) return;
    titleStyleTouched.current = true;
    setTitleStyle((previous) => { const next = { ...previous, ...patch, ...(patch.color ? { colorMode: "single" as const } : {}) }; next.width = Math.min(next.width, .98 - next.x); return next; });
    editorRevision.current += 1;
  }
  function applyAutomaticLayout() {
    if (!canApplyAutomaticLayout || !selected || busy || uncertain || requestGate.current) return;
    if (title.split(/\r?\n/u).length > 2) { setError("自动留白排版使用一至两行标题，请先调整换行。"); return; }
    setAutomaticLayoutTaskId(selected.id); setTitleStyle(coverGeneratedOverlayTitleStyle()); titleStyleTouched.current = true;
    editorRevision.current += 1; setError("");
    setNotice("已应用自动留白排版：标题在独立顶栏，完整图片位于下方。请检查预览后保存为新版本，不会重新生图。");
  }
  function adoptTask(task: CoverGenerationTask, guard: SelectionGuard = {}) {
    task = { ...task, creationScenario: task.creationScenario ?? scenario };
    if (guard.fingerprint) submissionBindings.current.set(task.id, guard.fingerprint);
    setResults(previous => dedupeCoverHistory([task, ...previous.filter(item => item.id !== task.id && (!task.assetId || item.assetId !== task.assetId))]));
    const expected = guard.fingerprint || submissionBindings.current.get(task.id)
      || submissionBindings.current.get(task.prepareOperationId || "") || submissionBindings.current.get(task.clientTraceId || "");
    const canSelect = guard.select !== false && (!expected || fingerprintRef.current === expected)
      && (guard.editorRevision === undefined || guard.editorRevision === editorRevision.current);
    if (canSelect) setSelected(task);
    else if (["done", "display_pending"].includes(task.status)) setNotice("原任务已完成，当前草稿保留不变。请从历史作品打开该结果。");
  }
  function receiveState(state: CoverGenerationState, guard: SelectionGuard = {}) {
    if (!currentOwner()) return;
    const task = state.pending?.task || state.history[0];
    if (task) adoptTask(task, guard);
    if (task?.status === "unknown") setUncertain(true);
  }
  function makeSnapshot(): Snapshot {
    if (!currentRequest.current || currentRequest.current.fingerprint !== fingerprint) currentRequest.current = {
      fingerprint, clientRequestId: !currentRequest.current && pending?.phase === "prepare" && pending.materialRevision === materialRevision ? pending.clientRequestId : uuid(),
    };
    return { fingerprint, titleRevision: titleRevision.current, titleStyle: { ...titleStyle }, materials: {
      schemaVersion: "cover-prepare/1", clientRequestId: currentRequest.current.clientRequestId, materialRevision,
      text, assets: materials.flatMap((asset) => asset.assetId ? [{ assetId: asset.assetId, role: asset.role, ...(asset.imageNumber ? { imageNumber: asset.imageNumber } : {}) }] : []),
      styleKey, outputRatio: ratio, ...(modelId ? { modelId } : {}), resolution,
      ...(customComposition && materials.length ? { imageMode: "compose" as const } : {}), ...(scenario === "product" && !preserveLegacyContentKind ? { contentKind: "product" as const } : {}), ...(manualTitle && title.trim() ? { manualTitle: title } : {}),
    } };
  }
  async function prepareRequest(body: Record<string, unknown>): Promise<PreparedCover> {
    const action = body.action === "analyze" ? "analyze" : "prepare";
    const { action: _action, ...input } = body; void _action;
    const response = await fetch(`/api/cover-workbench/${action}`, { method: "POST", headers: { Authorization: `Bearer ${identity.token}`, "Content-Type": "application/json" }, body: JSON.stringify(input) });
    const data = await response.json().catch(() => ({})) as PreparedCover;
    if (!response.ok && data.code === "COVER_PREPARATION_STALE" && data.reprepareRequired === true) {
      throw Object.assign(new Error(data.error || "制作方案已更新，请重新准备。"), { code: data.code, reprepareRequired: true });
    }
    if (!response.ok && !["unknown", "needs_input", "failed"].includes(data.status)) throw new Error(data.error || "制作方案暂未准备完成");
    if (!data.operationId || !["prepared", "analyzing", "needs_input", "plan_ready", "review_ready", "unknown", "failed"].includes(data.status)) throw new Error("制作任务状态不完整，请查询原任务后再继续");
    return data;
  }
  function applyPrepared(result: PreparedCover, snapshot: Snapshot, retainedDraft?: CoverReviewDraft) {
    if (!currentOwner()) return;
    setRecoveryIssue(result.analysisIssue || null);
    persistPending({ operationId: result.operationId, clientRequestId: snapshot.materials.clientRequestId,
      materialRevision: snapshot.materials.materialRevision, workflowVersion: 3, phase: result.status === "prepared" ? "prepare" : result.status === "review_ready" ? "review" : "analysis" });
    if (fingerprintRef.current === snapshot.fingerprint) {
      setBinding({ result, snapshot });
      if (result.analysis?.status === "ready") {
        let nextDraft = reviewDraftFromAnalysis(result.analysis);
        try { const stored = JSON.parse(localStorage.getItem(`cover-review:${identity.userId}:${result.operationId}`) || "null");
          if (stored?.analysisHash === result.analysisHash && stored.draft?.primaryTitle && stored.draft?.visualBrief) nextDraft = stored.draft;
        } catch { /* Only a local editable draft; server validates every confirmed field. */ }
        if (retainedDraft) {
          nextDraft = retainedDraft;
          try { localStorage.setItem(`cover-review:${identity.userId}:${result.operationId}`, JSON.stringify({ analysisHash: result.analysisHash, draft: nextDraft })); }
          catch { /* The active review stays editable when browser storage is full. */ }
        }
        setReviewDraft(nextDraft); setConfirmed(null);
      }
      if (result.analysis?.status === "ready") setAnalysisBinding({ fingerprint: snapshot.fingerprint, analysis: result.analysis, ...(result.layoutPlan ? { layoutPlan: result.layoutPlan } : {}) });
      if (result.renderPlan?.title && !manualTitleRef.current && titleRevision.current === snapshot.titleRevision) setTitle(result.renderPlan.title);
      if (result.renderPlan?.titleStyle && !titleStyleTouched.current) {
        setTitleStyle({ x: .08, y: .07, width: .84, scale: 1, color: "#FFF1B8", ...result.renderPlan.titleStyle });
      }
    }
    setNotice(result.notices?.join(" ") || "");
    if (result.status === "unknown" || result.status === "analyzing") { setUncertain(true); setError(result.error || "分析结果尚未确认，请查询原任务，避免重复费用。"); }
    else if (result.status === "failed" || result.status === "needs_input") {
      setError(result.error || result.notices?.join(" ") || "请补充材料后再继续。");
      if (!result.analysisIssue?.canRecoverFromReceipt) persistPending(null);
    }
  }
  // A saved cover stays immutable. The opposite orientation starts with a new
  // quote and a new request ID. Only an explicitly free analysis may run here.
  const pairedRatio = mainWorkspace && selected && isSavedCoverTask(selected) && !dirty && !originalLayout
    && (historyPreview ? scenario === "script" && historyPreview.briefText?.trim() : freshBinding?.result.status === "review_ready" && reviewDraft)
    ? ({ "4:3": "3:4", "3:4": "4:3", "16:9": "9:16", "9:16": "16:9" } as const)[selected.ratio] : null;
  async function prepareOtherOrientation() {
    if (!pairedRatio || pending || !selected) return;
    const savedStyle = historyPreview?.renderPlan?.coverModeId;
    await updateProductionSettings({ ratio: pairedRatio,
      ...(savedStyle && styleChoices.some(s => s.styleKey === savedStyle) ? { styleKey: savedStyle } : {}) }, true);
  }
  async function updateProductionSettings(patch: Partial<CoverProductionSettings>, fromSaved = false) {
    if (!draftReady || requestGate.current || busy || uncertain || (confirmed && !fromSaved)) return;
    if (fromSaved && (!pairedRatio || pending || patch.ratio !== pairedRatio)) return;
    const current = { styleKey, modelId, resolution, ratio };
    const next = { ...current, ...patch };
    if (!fromSaved && canonicalCoverValue(next) === canonicalCoverValue(current)) return;
    const commit = () => {
      setStyleKey(next.styleKey); setRatio(next.ratio); setModelId(next.modelId); setResolution(next.resolution);
    };
    const source = fromSaved ? historyPreview : null;
    if (!source && (!mainWorkspace || freshBinding?.result.status !== "review_ready" || !reviewDraft)) {
      commit(); bump(); return;
    }

    // Obtain the new server quote before replacing the review the member is editing.
    const inputs = source ? { text: source.briefText!, assets: [] } : editorInputs;
    const nextFingerprint = canonicalCoverValue({ ...inputs, ...next });
    const clientRequestId = uuid();
    const base = source ? { schemaVersion: "cover-prepare/1" as const, text: source.briefText!, assets: [] } : freshBinding?.snapshot.materials;
    if (!base) return;
    const snapshot: Snapshot = { titleStyle: { ...titleStyle }, titleRevision: titleRevision.current, fingerprint: nextFingerprint,
      materials: { ...base, clientRequestId, materialRevision: materialRevision + 1,
        styleKey: next.styleKey, modelId: next.modelId || undefined, resolution: next.resolution, outputRatio: next.ratio } };
    requestGate.current = true; setBusy("preparing"); setError("");
    try {
      let result = await prepareRequest({ action: "prepare", materials: snapshot.materials });
      if (result.status === "prepared" && result.quote?.analysis?.policy === "reuse_completed_analysis" && result.quote.analysis.amount === 0) {
        result = await prepareRequest({ action: "analyze", operationId: result.operationId, consent: { analysis: true } });
      }
      if (!currentOwner() || fingerprintRef.current !== fingerprint) return;
      if (result.status !== "prepared" && result.status !== "review_ready") throw new Error(result.error || "暂时无法应用这组设置，请稍后再试。");
      const sameAnalysis = !source && result.analysis && freshBinding?.result.analysis && result.analysisBilling?.reusedFromOperationId
        && canonicalCoverValue(reviewDraftFromAnalysis(result.analysis)) === canonicalCoverValue(reviewDraftFromAnalysis(freshBinding.result.analysis));
      if (source) {
        if (text.trim() && !previousDrafts.current.has(scenario)) previousDrafts.current.set(scenario, captureDraft());
        setText(source.briefText!); setTitle(""); setManualTitle(false); manualTitleRef.current = false;
        setRecoverable(null); setHistoryPreview(null); setHistoryOpen(false);
      }
      if (fromSaved) { setSelected(null); setPreviewError(""); setAutomaticLayoutTaskId(""); }
      commit(); setMaterialRevision(snapshot.materials.materialRevision); editorRevision.current += 1;
      fingerprintRef.current = nextFingerprint; currentRequest.current = { fingerprint: nextFingerprint, clientRequestId };
      confirmationRequest.current = null; setConfirmed(null); setReviewDraft(null); setAnalysisBinding(null);
      applyPrepared(result, snapshot, sameAnalysis && reviewDraft ? reviewDraft : undefined);
      setNotice(result.status === "review_ready" ? "生成设置和报价已更新。" : "设置已更新，请确认本次拆解费用。");
    } catch (cause) {
      if (currentOwner()) setError(message(cause, "更新设置失败，当前方案已保留。"));
    } finally { requestGate.current = false; if (currentOwner()) setBusy(null); }
  }

  async function renderOriginal(sourceAssetId: string, renderPlan: WorkbenchRenderPlan, briefText: string, prompt = "", guard: SelectionGuard = {}) {
    const response = await fetch("/api/cover/render", { method: "POST", headers: { Authorization: `Bearer ${identity.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ sourceAssetId, plan: renderPlan, authoring: { briefText, prompt } }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.persisted !== true || data.cloudStored !== true || !data.assetId || !data.historyRecordId
        || data.renderedText?.title !== renderPlan.title || data.width !== renderPlan.outputSpec.width || data.height !== renderPlan.outputSpec.height) {
      throw new Error(data.error || "封面保存尚未确认，可重试排版；不会重新生成图片");
    }
    if (data.historyVisible === false) throw new Error("这张封面已从成品移出，修改后可另存为新作品");
    const task: CoverGenerationTask = { id: `cover-render-${data.assetId}`, title: renderPlan.title, subtitle: renderPlan.subtitle, ratio: renderPlan.aspectRatio,
      prompt, briefText, source: "生成", status: "done", createdAt: data.createdAt || new Date().toISOString(), taskNo: data.taskNo || 1,
      renderPlan, backgroundAssetId: sourceAssetId, assetId: data.assetId, historyRecordId: data.historyRecordId, storageKey: data.key,
      url: data.url, cloudStored: true, outputWidth: data.width, outputHeight: data.height, sourceWidth: data.sourceWidth, sourceHeight: data.sourceHeight };
    if (currentOwner()) adoptTask(task, guard);
    return task;
  }
  async function reviewRequest<T>(path: string, body?: unknown): Promise<T> {
    const response = await fetch(`/api/cover-workbench/${path}`, { method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${identity.token}`, "Content-Type": "application/json" }, cache: "no-store",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error || "操作暂未完成，请查询原任务"), { code: data.code, status: response.status, quote: data.quote,
      action: data.action, originalConfirmationId: data.originalConfirmationId });
    return data as T;
  }
  function changeReviewDraft(next: CoverReviewDraft) {
    if (busy || uncertain || confirmed || !freshBinding) return;
    setReviewDraft(next); confirmationRequest.current = null;
    try { localStorage.setItem(`cover-review:${identity.userId}:${freshBinding.result.operationId}`,
      JSON.stringify({ analysisHash: freshBinding.result.analysisHash, draft: next })); } catch { /* Server confirmation remains authoritative. */ }
  }
  async function receiveReviewExecution(first: CoverReviewExecution, snapshot?: Snapshot, submitted = freshBinding) {
    let result = first;
    for (let poll = 0; currentOwner(); poll++) {
      if (result.status === "confirmed" || (result.status === "claimed" && result.canPoll === false)) {
        setUncertain(false); setError("");
        setNotice(result.issue?.message || "方案已保留，图片尚未提交。可继续已确认的生成。"); return;
      }
      const task = result.task || result.activeAttempt?.task;
      if (task) {
        if (snapshot) { submissionBindings.current.set(task.id, snapshot.fingerprint); submissionBindings.current.set(result.confirmationId, snapshot.fingerprint); }
        adoptTask(task, snapshot ? { fingerprint: snapshot.fingerprint, editorRevision: snapshot.editorRevision } : { select: true });
      }
      if (result.status === "completed" && task && isSavedCoverTask(task)) {
        const currentSubmission = snapshot && fingerprintRef.current === snapshot.fingerprint
          && snapshot.editorRevision !== undefined && editorRevision.current === snapshot.editorRevision;
        if (currentSubmission && task.backgroundAssetId && task.renderPlan && coverTextRendering(task.renderPlan).mode !== "native") {
          // The completed overlay is already saved. Its exact frozen editor
          // values prevent an untouched result from becoming a new dirty draft.
          setTitle(task.renderPlan.title); setRatio(task.ratio); setStyleKey(task.renderPlan.coverModeId || styleKey);
          if (task.renderPlan.titleStyle) setTitleStyle({ x: .08, y: .07, width: .84, scale: 1, color: "#583A27", ...task.renderPlan.titleStyle });
        }
        setUncertain(false); persistPending(null);
        setNotice(snapshot && !currentSubmission ? "原任务已完成，当前草稿保留不变。请从历史作品打开该结果。" : "封面已保存，可检查成品并下载。");
        void refreshHistory(); return currentSubmission && task.ratio === snapshot.materials.outputRatio ? task : undefined;
      }
      if (result.status === "failed") {
        setUncertain(false); setConfirmed(null); confirmationRequest.current = null;
        persistPending(submitted ? { workflowVersion: 3, operationId: submitted.result.operationId,
          clientRequestId: submitted.snapshot.materials.clientRequestId, phase: "review", materialRevision: submitted.snapshot.materials.materialRevision } : null);
        setError(result.error || result.issue?.message || "本次生成已结束，未完成封面。原费用记录已保留。");
        setNotice("本次失败记录已保留。可回到拆解方案修改后，再明确确认新版本。"); return;
      }
      if (!result.canPoll || !["claimed", "submitted", "delivery_pending"].includes(result.status) || poll >= 90) {
        setUncertain(true); setError(result.error || result.issue?.message || "原任务仍待确认，请查询状态；不会重新提交生成。"); return;
      }
      await new Promise(resolve => window.setTimeout(resolve, 2000));
      if (!currentOwner()) return;
      result = await reviewRequest<CoverReviewExecution>(`execute?confirmationId=${encodeURIComponent(result.confirmationId)}`);
    }
  }
  // Prepare both independent image quotes before accepting either order. The
  // second plan may only use an already completed, free analysis.
  async function preparePair(first: PreparedBinding): Promise<PreparedBinding> {
    const original = first.snapshot.materials;
    const image = first.result.quote?.image;
    if (confirmed || originalLayout || !["4:3", "3:4"].includes(original.outputRatio) ||
        !image?.ready || !image.modelId || !Number.isFinite(image.amount) || !first.result.analysis) {
      throw new Error("当前方案暂时无法生成双版，请重新核对尺寸和单张费用。");
    }
    const outputRatio = original.outputRatio === "4:3" ? "3:4" : "4:3";
    const snapshot: Snapshot = { ...first.snapshot, fingerprint: canonicalCoverValue({ ...editorInputs, ratio: outputRatio }),
      materials: { ...original, outputRatio, clientRequestId: uuid(), materialRevision: materialRevision + 1 } };
    const quote = await prepareRequest({ action: "prepare", materials: snapshot.materials });
    const matches = (row: PreparedCover) => row.operationId !== first.result.operationId
      && row.materials?.outputRatio === outputRatio && row.quote?.image?.ready
      && canonicalCoverValue(row.quote.image) === canonicalCoverValue(image);
    if (quote.status !== "prepared" || !matches(quote) || quote.quote?.analysis?.amount !== 0 ||
        quote.quote.analysis.policy !== "reuse_completed_analysis") {
      throw new Error("双版的报价或拆解条件已变化，尚未提交生图。请核对设置或选择单个尺寸。");
    }
    const result = await prepareRequest({ action: "analyze", operationId: quote.operationId, consent: { analysis: true } });
    if (result.status !== "review_ready" || result.operationId !== quote.operationId || !matches(result) ||
        !result.analysisHash || !result.quote?.imageQuoteHash || !result.analysisBilling?.reusedFromOperationId ||
        result.analysisBilling.creditsCharged !== 0 || !result.analysis ||
        canonicalCoverValue(reviewDraftFromAnalysis(result.analysis)) !== canonicalCoverValue(reviewDraftFromAnalysis(first.result.analysis))) {
      throw new Error("两种尺寸的方案或报价不一致，尚未提交生图。请核对后重试。");
    }
    return { result, snapshot };
  }
  async function confirmAndGenerate(pair = false) {
    if (requestGate.current || busy || uncertain || !freshBinding || !reviewDraft) return;
    const parent = freshBinding.result;
    if (parent.status !== "review_ready" || !parent.analysisHash || !parent.quote?.imageQuoteHash) {
      setError("当前方案缺少确认依据，请查询原分析任务。"); return;
    }
    requestGate.current = true; setBusy("generating"); setError("");
    const revision = editorRevision.current;
    try {
      if (!pair) return await submitVersion(freshBinding, reviewDraft, confirmed);
      setPairStep(1);
      const second = await preparePair(freshBinding);
      if (!currentOwner() || editorRevision.current !== revision || fingerprintRef.current !== fingerprint) return;
      const first = await submitVersion(freshBinding, reviewDraft, null);
      if (!first || !currentOwner() || editorRevision.current !== revision || fingerprintRef.current !== fingerprint) return;
      // Move the recovery pointer to the second version only after the first
      // original and its history record have been saved.
      const { snapshot, result } = second;
      setPairStep(2); setSelected(null); setConfirmed(null); confirmationRequest.current = null;
      setRatio(snapshot.materials.outputRatio); setMaterialRevision(snapshot.materials.materialRevision);
      editorRevision.current += 1; fingerprintRef.current = snapshot.fingerprint;
      currentRequest.current = { fingerprint: snapshot.fingerprint, clientRequestId: snapshot.materials.clientRequestId };
      applyPrepared(result, snapshot, reviewDraft);
      setNotice(`${first.ratio} 已保存，正在生成 ${snapshot.materials.outputRatio}。`);
      const last = await submitVersion(second, reviewDraft, null);
      if (last && currentOwner()) setNotice("横竖两版已保存，可在最近作品中勾选下载。");
    } catch (cause) {
      if (currentOwner()) setError(message(cause, "双版核价未完成，请检查当前方案。"));
    } finally {
      requestGate.current = false;
      if (currentOwner()) { setBusy(null); if (pair) setPairStep(0); }
    }
  }
  async function submitVersion(submitted: PreparedBinding, edits: CoverReviewDraft, prior: PreparedCover | null) {
    const parent = submitted.result;
    const materialRevision = submitted.snapshot.materials.materialRevision;
    const requestHash = canonicalCoverValue({ operationId: parent.operationId, analysisHash: parent.analysisHash,
      imageQuoteHash: parent.quote?.imageQuoteHash, edits });
    if (confirmationRequest.current?.hash !== requestHash) confirmationRequest.current = { hash: requestHash, key: uuid() };
    const clientRequestId = confirmationRequest.current.key;
    const generationSnapshot = { ...submitted.snapshot, editorRevision: editorRevision.current };
    let executeStarted = false;
    try {
      let child = prior;
      if (!child) {
        persistPending({ workflowVersion: 3, clientRequestId, phase: "confirmation", materialRevision });
        child = await reviewRequest<PreparedCover>("confirm", { operationId: parent.operationId, clientRequestId,
          expectedAnalysisHash: parent.analysisHash, edits, expectedImageQuoteHash: parent.quote?.imageQuoteHash, consent: { image: true } });
        if (!currentOwner()) return;
        setConfirmed(child);
      }
      const confirmationId = child.confirmationId || child.operationId;
      persistPending({ workflowVersion: 3, operationId: confirmationId, clientRequestId, phase: "generation", materialRevision });
      executeStarted = true;
      const result = await reviewRequest<CoverReviewExecution>("execute", { confirmationId });
      if (currentOwner()) return await receiveReviewExecution(result, generationSnapshot, submitted);
    } catch (cause) {
      if (currentOwner()) {
        if (cause instanceof Error && "status" in cause && cause.status === 409
          && "code" in cause && cause.code === "COVER_CONFIRMATION_QUERY_ORIGINAL"
          && "action" in cause && cause.action === "query_original"
          && "originalConfirmationId" in cause && typeof cause.originalConfirmationId === "string"
          && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(cause.originalConfirmationId)) {
          setConfirmed(null); confirmationRequest.current = null; setUncertain(true);
          persistPending({ workflowVersion: 3, operationId: cause.originalConfirmationId, clientRequestId, phase: "generation", materialRevision });
          setError(message(cause, "原确认订单仍待查询。"));
          setNotice("你的拆解修改已保留。请点击“查询原任务状态”读取原订单；不会重新分析或提交图片。");
          return;
        }
        const definitiveRejection = !executeStarted && cause instanceof Error && "status" in cause && typeof cause.status === "number" && cause.status >= 400 && cause.status < 500;
        setUncertain(!definitiveRejection); setError(message(cause, "确认或生成状态尚未确认，请查询原任务。"));
        if (definitiveRejection && "quote" in cause && isRecord(cause.quote) && typeof cause.quote.imageQuoteHash === "string") {
          const nextQuote = cause.quote as PreparedCover["quote"];
          setBinding(previous => previous?.result.operationId === parent.operationId
            ? { ...previous, result: { ...previous.result, quote: nextQuote } } : previous);
          confirmationRequest.current = null;
          setNotice("图片费用已更新，请核对后再次确认。原分析和你的修改均已保留。");
        }
        if (definitiveRejection) persistPending({ workflowVersion: 3, operationId: parent.operationId,
          clientRequestId: submitted.snapshot.materials.clientRequestId, phase: "review", materialRevision });
      }
    }
  }
  async function primaryAction(accepted?: PreparedCover["quote"]) {
    if (requestGate.current || busy || uncertain) return;
    if (freshBinding?.result.status === "review_ready") { setNotice("请检查拆解方案，确认后再生成封面。"); return; }
    if (freshBinding && ["failed", "needs_input"].includes(freshBinding.result.status)) { setError(freshBinding.result.error || "请先查询原任务，或按提示调整材料。"); return; }
    if (!text.trim() && !title.trim()) { setError(scenario === "product" ? "请先填写商品介绍。" : "请先填写文案或封面标题。"); return; }
    if ((scenario === "reference" || scenario === "background") && !materials.length) {
      setError(scenario === "reference" ? "请先添加参考封面。" : "请先添加背景图片。"); return;
    }
    if (materials.some((asset) => asset.status !== "ready")) { setError("请等待图片上传完成，或移除失败的图片后重试。"); return; }
    if (originalLayout && referenceCount === 0 && manualTitle && title.trim()) { await saveOrDownload(false); return; }
    requestGate.current = true; setError("");
    const snapshot = freshBinding ? { ...freshBinding.snapshot, titleStyle: { ...titleStyle } } : makeSnapshot();
    let wasAnalysis = Boolean(freshBinding);
    setBusy(wasAnalysis ? "analyzing" : "preparing");
    setNotice(wasAnalysis ? "正在拆解内容，请稍候。" : "正在核对模型和费用，尚未开始拆解。");
    persistPending({ clientRequestId: snapshot.materials.clientRequestId, materialRevision: snapshot.materials.materialRevision,
      phase: wasAnalysis ? "analysis" : "prepare", workflowVersion: 3, ...(freshBinding ? { operationId: freshBinding.result.operationId } : {}) });
    try {
      let result = await prepareRequest(freshBinding
        ? { action: "analyze", operationId: freshBinding.result.operationId, consent: { analysis: true } }
        : { action: "prepare", materials: snapshot.materials });
      if (!currentOwner()) return;
      // Only a user click on the quoted draft can cross the consent boundary.
      // Never advance a late response, changed price, pending or replayed order.
      if (!freshBinding && accepted && result.status === "prepared") {
        if (snapshot.fingerprint !== fingerprintRef.current) return;
        if (!accepted.analysis || !accepted.image?.ready
          || canonicalCoverValue(accepted.analysis) !== canonicalCoverValue(result.quote?.analysis)
          || canonicalCoverValue(accepted.image) !== canonicalCoverValue(result.quote?.image)) {
          applyPrepared(result, snapshot);
          setNotice("模型或费用已更新，请核对后点击拆解内容。本次未调用模型。");
          return;
        }
        persistPending({ workflowVersion: 3, phase: "analysis", operationId: result.operationId,
          clientRequestId: snapshot.materials.clientRequestId, materialRevision: snapshot.materials.materialRevision });
        wasAnalysis = true; setBusy("analyzing"); setNotice("正在拆解内容…");
        result = await prepareRequest({ action: "analyze", operationId: result.operationId, consent: { analysis: true } });
        if (!currentOwner()) return;
      }
      applyPrepared(result, snapshot);
      if (result.status === "review_ready") setNotice("拆解已完成。请检查并编辑拆解方案，确认后再生成封面。");
      else if (result.status === "prepared") setNotice(result.quote?.analysis?.amount === 0
        ? "可以沿用已有拆解，确认后查看方案，本次不收取分析费用。"
        : "费用已列出。请点击「确认费用并拆解」开始分析，生成图片前会另行确认。");
    } catch (cause) {
      if (currentOwner()) {
        if (cause instanceof Error && "code" in cause && cause.code === "COVER_PREPARATION_STALE" && "reprepareRequired" in cause && cause.reprepareRequired === true) {
          setBinding(null); persistPending(null); currentRequest.current = null; setUncertain(false);
          setError(message(cause, "制作方案已更新，请重新准备。"));
          setNotice("文案和图片已保留。此次未发起新的分析或生图，重新准备拆解并确认费用。");
        } else { setError(message(cause, "制作尚未完成，请查询原任务")); setUncertain(wasAnalysis); }
      }
    } finally { requestGate.current = false; if (currentOwner()) setBusy(null); }
  }
  // A failed analysis may have lost its local pointer before a parser update.
  // Query only the signed-in owner's latest operation and offer explicit restore.
  async function findLastAnalysis() {
    if (pending || freshBinding || busy || uncertain || requestGate.current) return;
    requestGate.current = true;
    setBusy("preparing"); setError(""); setRecoverable(null); setNotice("正在核对最近一次拆解的原始回复…");
    const revision = editorRevision.current;
    try {
      const result = await reviewRequest<PreparedCover>(`operations?scenario=${scenario}`);
      if (!currentOwner()) return;
      if (editorRevision.current !== revision) { setNotice("输入已更新，已保留当前材料。"); return; }
      if (result.kind !== "analysis" || result.status !== "review_ready" || !result.materials || result.generationStarted
        || coverMaterialScenario(result.materials) !== scenario) {
        setNotice(result.error || "最近的任务没有可恢复的拆解方案。已生成的封面可在历史作品中查看。"); return;
      }
      setRecoverable(result);
      setNotice("找到上次拆解。点击「恢复原任务材料」载入文案和方案，无需再次付费分析。");
    } catch (cause) {
      if (currentOwner()) setError(message(cause, "暂时无法读取上次拆解，请稍后再查。"));
    } finally { requestGate.current = false; if (currentOwner()) setBusy(null); }
  }
  async function recover(reopening = false) {
    if (!pending || requestGate.current) return;
    requestGate.current = true; setBusy("preparing"); setError("");
    try {
      const query = new URLSearchParams(pending.operationId ? { operationId: pending.operationId } : { clientRequestId: pending.clientRequestId });
      if (pending.workflowVersion === 3 || reopening) {
        const result = await reviewRequest<PreparedCover>(`operations?${query}`);
        if (!currentOwner()) return;
        if (result.generationStarted) {
          // These are pre-review-workflow images. The next explicit query must
          // use their original generation receipt, even if the browser stored a newer marker.
          persistPending({ operationId: result.operationId, clientRequestId: pending.clientRequestId,
            phase: "generation", materialRevision: pending.materialRevision });
          setUncertain(true); setNotice("原单已有生图记录，请查询原任务查看交付状态。"); return;
        }
        if (result.kind === "confirmation") {
          setConfirmed(result);
          const confirmationId = result.confirmationId || result.operationId;
          const execution = await reviewRequest<CoverReviewExecution>(`execute?confirmationId=${encodeURIComponent(confirmationId)}`);
          if (!currentOwner()) return;
          if (execution.status === "confirmed" || (execution.status === "claimed" && execution.canPoll === false)) {
            setUncertain(false); setRecoverable(result); setNotice("方案已确认，尚未提交图片。恢复方案后可继续生成。");
            if (reopening) await restorePrepared(result, true);
            return;
          }
          if (execution.status === "failed") {
            if (!result.originalAnalysisOperationId) throw new Error("失败记录缺少原分析关联，请保留原任务并联系管理员。");
            const original = await reviewRequest<PreparedCover>(`operations?operationId=${encodeURIComponent(result.originalAnalysisOperationId)}`);
            if (!currentOwner()) return;
            await receiveReviewExecution(execution);
            setRecoverable(original);
            persistPending({ workflowVersion: 3, operationId: original.operationId,
              clientRequestId: original.materials?.clientRequestId || pending.clientRequestId, phase: "review" });
            setNotice("本次生成失败。恢复原分析方案后可修改并确认新版本，原分析不重复收费。"); return;
          }
          await receiveReviewExecution(execution); return;
        }
        setRecoveryIssue(result.analysisIssue || null);
        if (["analyzing", "unknown"].includes(result.status)) { setUncertain(true); setError(result.error || "原分析仍在处理中，请稍后查询。"); return; }
        setUncertain(false);
        if (result.materials && ["prepared", "review_ready"].includes(result.status)) {
          setRecoverable(result); setNotice("原分析已找到。恢复方案即可继续编辑，不会重复分析。");
          if (reopening) await restorePrepared(result, true);
        } else { setError(result.error || "原分析未完成，请按提示处理。"); if (!result.analysisIssue?.canRecoverFromReceipt) persistPending(null); }
        return;
      }
      const response = await fetch(`/api/cover/prepare?${query}`, { headers: { Authorization: `Bearer ${identity.token}` }, cache: "no-store" });
      const result = await response.json().catch(() => ({})) as PreparedCover;
      if (!response.ok) throw new Error(result.error || "原任务状态暂时无法确认");
      if (!currentOwner()) return;
      setRecoveryIssue(result.analysisIssue || null);
      if (!result.operationId) {
        if (pending.operationId) throw new Error("原任务记录暂不可用，请稍后查询；不会重新提交生成。");
        setUncertain(false); persistPending(null); setNotice("未找到已提交的制作任务，可重新准备当前方案。"); return;
      }
      if (["unknown", "analyzing"].includes(result.status)) { setError(result.error || "原任务仍未确认，请稍后再次查询。不会重复提交分析。"); return; }
      setUncertain(false);
      if (result.status === "plan_ready" && result.route !== "original_layout" && result.generationIdentity) {
        const restored = await runCoverGeneration({ userId: identity.userId, token: identity.token, storage: storage.current, recovery: true,
          identity: result.generationIdentity, ...(result.task ? { task: result.task } : {}),
          isCurrentPageActive: currentOwner, onState: (state) => receiveState(state, { select: false }) });
        if (!currentOwner()) return;
        receiveState(restored.state, { select: false }); setNotice(restored.message);
        if (restored.state.pending) { setUncertain(true); return; }
        const existing = restored.state.history.find((task) => task.prepareOperationId === result.operationId);
        if (existing && ["done", "display_pending", "failed", "cancelled"].includes(existing.status)) {
          if (["done", "display_pending"].includes(existing.status) && !isSavedCoverTask(existing)) {
            setUncertain(true); setError("原图已经生成，成品保存仍待确认。请保留原任务，不要重复制作。"); return;
          }
          adoptTask(existing, { select: false }); persistPending(null); void refreshHistory(); return;
        }
      }
      if (["prepared", "plan_ready"].includes(result.status) && result.materials) {
        setRecoverable(result);
        setNotice(result.status === "plan_ready" ? "原任务分析已完成，可恢复原任务材料后继续；不会重复分析。" : "原任务尚未开始分析，可恢复其材料并确认费用。");
      } else { setError(result.error || "原任务已结束，请查看历史作品。"); if (!result.analysisIssue?.canRecoverFromReceipt) persistPending(null); }
      void refreshHistory();
    } catch (cause) {
      if (!currentOwner()) return;
      if (pending.phase === "prepare" && !pending.operationId && cause instanceof Error && "code" in cause && cause.code === "COVER_OPERATION_NOT_FOUND") {
        // Only a free preparation with no server ID can fall back to the entry form.
        if (pending.materialRevision === materialRevision) currentRequest.current = { fingerprint: fingerprintRef.current, clientRequestId: pending.clientRequestId };
        persistPending(null); setUncertain(false); setNotice("上次准备未创建任务，可继续准备当前文案。"); return;
      }
      setUncertain(true); setError(message(cause, "原任务尚未确认"));
    }
    finally { requestGate.current = false; if (currentOwner()) setBusy(null); }
  }
  async function restorePrepared(result = recoverable, reopening = false) {
    if (!result || (busy && !reopening)) return;
    const restoreRevision = editorRevision.current;
    setBusy("preparing"); setError("");
    try {
      const recoveredChild = result.kind === "confirmation" ? result : null;
      if (recoveredChild) {
        if (!recoveredChild.originalAnalysisOperationId) throw new Error("确认记录缺少原分析关联，请保留任务并联系管理员。");
        result = await reviewRequest<PreparedCover>(`operations?operationId=${encodeURIComponent(recoveredChild.originalAnalysisOperationId)}`);
      } else if (result.status === "plan_ready" && result.workflowVersion !== 3) {
        result = await reviewRequest<PreparedCover>(`operations?operationId=${encodeURIComponent(result.operationId)}`);
        if (result.generationStarted) throw new Error("这个历史任务已经提交图片，请查询原任务或从历史作品查看。");
      }
      const saved = result.materials;
      if (!saved) throw new Error("原任务材料尚未完整读取，请稍后查询。");
      const restoredTitle = saved.manualTitle || result.renderPlan?.title || "";
      const restoredStyle = saved.styleKey as CoverVisualStyle;
      const restoredResolution = saved.resolution || "2K";
      const restoredFingerprint = canonicalCoverValue({ text: saved.text, assets: saved.assets, styleKey: restoredStyle, ratio: saved.outputRatio,
        modelId: saved.modelId || "", resolution: restoredResolution, ...(saved.contentKind === "product" ? { contentKind: "product" } : {}),
        ...(saved.imageMode === "compose" ? { imageMode: "compose" } : {}),
        ...(saved.manualTitle ? { manualTitle: restoredTitle } : {}) });
      if (!currentOwner()) return;
      const canRestoreDraft = () => editorRevision.current === restoreRevision;
      if (!canRestoreDraft()) return;
      const restored = await Promise.all(saved.assets.map(async (asset, index): Promise<WorkbenchMaterial> => ({
        id: uuid(), assetId: asset.assetId, role: asset.role, name: `原任务图片 ${index + 1}`, status: "ready", previewUrl: ownedUrl(await authFetch(asset.assetId)),
        ...(asset.imageNumber ? { imageNumber: asset.imageNumber } : {}),
      })));
      if (!currentOwner()) return;
      if (!canRestoreDraft()) return;
      // An image role can change inside a reference plan without changing its studio.
      const restoredScenario = pending?.scenario ?? (saved.contentKind === "product" ? "product" : saved.imageMode === "compose" && restored.length ? "reference" : inferCoverScenario(restored));
      setText(saved.text); setMaterials(restored); setScenarioState(restoredScenario); setStyleKey(restoredStyle); setRatio(saved.outputRatio); setModelId(saved.modelId || ""); setResolution(restoredResolution);
      setImageModeState(saved.imageMode === "compose" ? "compose" : "preserve");
      setPreserveLegacyContentKind(saved.contentKind !== "product" && restoredScenario === "product");
      nextImageNumber.current = Math.max(1, ...restored.map((asset) => (asset.imageNumber || 0) + 1));
      setTitle(restoredTitle); setManualTitle(Boolean(saved.manualTitle)); manualTitleRef.current = Boolean(saved.manualTitle);
      titleRevision.current += 1; editorRevision.current += 1; setMaterialRevision(saved.materialRevision);
      currentRequest.current = { fingerprint: restoredFingerprint, clientRequestId: saved.clientRequestId };
      const restoredTitleStyle = { x: .08, y: .07, width: .84, scale: 1, color: "#583A27", ...result.renderPlan?.titleStyle };
      if (!reopening || !titleStyleTouched.current) setTitleStyle(restoredTitleStyle);
      titleStyleTouched.current = true; setSelected(null);
      setBinding({ result, snapshot: { materials: saved, fingerprint: restoredFingerprint, titleRevision: titleRevision.current, titleStyle: restoredTitleStyle } });
      if (result.analysis) {
        let draft = recoveredChild?.confirmedPlan || reviewDraftFromAnalysis(result.analysis);
        if (!recoveredChild) {
          try { const stored = JSON.parse(localStorage.getItem(`cover-review:${identity.userId}:${result.operationId}`) || "null");
            if (stored?.analysisHash === result.analysisHash && stored.draft?.primaryTitle && stored.draft?.visualBrief) draft = stored.draft;
          } catch { /* Restore the analysis if the optional draft is unreadable. */ }
        }
        setReviewDraft(draft); setConfirmed(recoveredChild);
      }
      if (result.analysis?.status === "ready") setAnalysisBinding({ fingerprint: restoredFingerprint, analysis: result.analysis, ...(result.layoutPlan ? { layoutPlan: result.layoutPlan } : {}) });
      persistPending({ workflowVersion: 3, operationId: recoveredChild?.operationId || result.operationId,
        clientRequestId: recoveredChild?.materials?.clientRequestId || saved.clientRequestId,
        materialRevision: saved.materialRevision, phase: recoveredChild ? "generation" : result.status === "prepared" ? "prepare" : "review" });
      setRecoverable(null); setNotice("已恢复原任务材料。确认后会继续原任务，不会重复购买同一次分析。");
    } catch (cause) { if (currentOwner()) setError(message(cause, "原任务图片无法读取，请保留任务记录后联系管理员。")); }
    finally { if (currentOwner()) setBusy(null); }
  }
  async function saveCurrent(): Promise<CoverGenerationTask> {
    const expectedRevision = editorRevision.current;
    if (selected && !editableSelected) return selected;
    if (!title.trim()) throw new Error("请先填写封面标题。");
    if (title.length > 80 || title.split(/\r?\n/u).length > 3) throw new Error("封面标题最多 80 字、3 行，请调整后再保存。");
    if (selected && editableSelected) {
      if (!dirty) return selected;
      // An edited layout has no generation attempt of its own. Keep its source
      // distinguishable even for a text-only product or a reference with a subject.
      const editedPlan = mainWorkspace && (scenario === "product" || scenario === "reference")
        ? { ...plan, subjectModeId: scenario === "product" ? "product" as const : "semantic" as const } : plan;
      const next = await saveCoverCompositionEdit({ userId: identity.userId, token: identity.token, task: selected, plan: editedPlan,
        storage: storage.current, onState: (state) => receiveState(state, { editorRevision: expectedRevision }) });
      const saved = next.history[0];
      if (!saved?.assetId || saved.status !== "done") throw new Error("排版保存尚未确认，请稍后查询。");
      return saved;
    }
    if (selected) return selected;
    if (!originalMaterial?.assetId) throw new Error("请先生成封面，或添加一张图片并选择保留原图。");
    return renderOriginal(originalMaterial.assetId, plan, text, "", { editorRevision: expectedRevision });
  }
  async function saveOrDownload(download: boolean, originals?: CoverGenerationTask[]) {
    if (busy || uncertain || requestGate.current) return false;
    if (originals && (!originals.length || !originals.every(task => isSavedCoverTask(task) && (!mainWorkspace || task.creationScenario === scenario)))) return false;
    if (!originals && previewSourceAssetId && (!selected || dirty) && (previewBusy || !currentRenderedPreviewUrl || renderedPreviewError)) {
      setError(renderedPreviewError || "当前排版预览正在更新，请稍后保存。"); return false;
    }
    requestGate.current = true; setBusy(download ? "downloading" : "rendering"); setError(""); setExportStatus(null);
    const revision = editorRevision.current;
    const controller = new AbortController();
    fileTransfer.current = controller;
    const valid = () => currentOwner() && !controller.signal.aborted && revision === editorRevision.current;
    try {
      const first = originals?.[0] ?? selected;
      const archive = Boolean(originals && originals.length > 1);
      const mime = !dirty && previewFormat.current?.task === first ? previewFormat.current.mime : undefined;
      const name = archive ? `封面原图-${originals!.length}张.zip` : first && !dirty ? albumFileName(first, mime || "image/png") : coverExportName(first?.ratio || ratio, mime);
      // The system picker needs the user's click, before any fetch or rendering.
      const file = download ? await chooseCoverFile(first?.ratio || ratio, mime, name, archive) : null;
      if (!valid()) return false;
      if (download && !file) {
        const allowed = await new Promise<boolean>(resolve => {
          controller.signal.addEventListener("abort", () => resolve(false), { once: true });
          setSavePrompt({ filename: name, decide: resolve });
        });
        if (!allowed || !valid()) return false;
      }
      const saved = originals?.[0] ?? await saveCurrent();
      if (!valid()) return false;
      if (!download) { setNotice("当前排版已保存，可从历史作品继续编辑。"); return true; }
      let count = 0;
      const read = (task: CoverGenerationTask) => {
        if (!valid()) throw new DOMException("Cancelled", "AbortError");
        setExportStatus({ message: archive ? `正在打包原图 · ${++count} / ${originals!.length}` : "正在保存原图…" });
        return fetchCoverResultBlob(task, identity.token, (path, init) => fetch(path, { ...init, signal: controller.signal }));
      };
      const blob = archive ? await coverAlbumArchive(originals!, read, controller.signal) : await read(saved);
      if (!valid()) return false;
      if (file) {
        await writeCoverFile(file, blob);
        if (valid()) setExportStatus({ message: `已保存为「${file.handle.name}」` });
      } else {
        // The user explicitly chose browser download in the fallback sheet.
        const anchor = document.createElement("a");
        const url = ownedUrl(blob);
        anchor.href = url;
        anchor.download = archive ? name : albumFileName(saved, blob.type.split(";")[0]);
        document.body.appendChild(anchor);
        try { anchor.click(); } finally {
          anchor.remove();
          window.setTimeout(() => { if (urls.current.delete(url)) URL.revokeObjectURL(url); }, 30_000);
        }
        setExportStatus({ message: "已交给浏览器，请在浏览器下载记录中查看保存位置。" });
      }
      return true;
    } catch (cause) {
      if (valid()) {
        if (download && cause instanceof DOMException && cause.name === "AbortError") setExportStatus({ message: "已取消下载。" });
        else if (download) setExportStatus({ message: message(cause, "文件保存失败，请重新选择保存位置。"), error: true });
        else setError(message(cause, "排版保存暂未完成"));
      }
      return false;
    } finally {
      requestGate.current = false; fileTransfer.current = null;
      if (active.current) { setSavePrompt(null); setBusy(null); }
    }
  }
  function openHistory(task: CoverGenerationTask) {
    if (busy || (mainWorkspace && task.creationScenario !== scenario)) return;
    // Preview in place. An edit always forks a draft, including for overlay layouts.
    if (mainWorkspace && isSavedCoverTask(task)) {
      setHistoryPreview(task); setPreviewError("");
      return;
    }
    editLayout(task);
  }
  function editLayout(task: CoverGenerationTask) {
    if (mainWorkspace && (busy || uncertain || pending || task.creationScenario !== scenario)) return;
    if (mainWorkspace) {
      if (!previousDrafts.current.has(scenario)) previousDrafts.current.set(scenario, captureDraft());
      setText(task.briefText || ""); setMaterials([]); nextImageNumber.current = 1;
      setBinding(null); setReviewDraft(null); setConfirmed(null); setRecoverable(null); setRecoveryIssue(null);
      currentRequest.current = null; confirmationRequest.current = null;
    }
    setHistoryPreview(null);
    setAutomaticLayoutTaskId("");
    setSelected(task); if (!mainWorkspace) setHistoryOpen(false); setPreviewError("");
    setAnalysisBinding(null);
    setTitle(task.title); setManualTitle(true); titleRevision.current += 1;
    if (task.renderPlan && (task.renderPlan as { planVersion?: number }).planVersion === 2) {
      setRatio(task.ratio); setStyleKey(task.renderPlan.coverModeId || "cartoon");
      const savedStyle = task.renderPlan.titleStyle;
      if (savedStyle) { setTitleStyle({ x: .08, y: .07, width: .84, scale: 1, color: "#583A27", ...savedStyle }); titleStyleTouched.current = true; }
      setNotice(coverTextRendering(task.renderPlan).mode === "native"
        ? "已打开完整含字封面，可直接下载。请核对图片中的中文；更换标题需要制作新封面并确认费用。"
        : "已打开保存版本，修改标题和排版不会重新生成图片。");
    } else setNotice("此历史作品使用旧排版版本，可查看和下载；完整编辑需要原始图层。");
    editorRevision.current += 1;
  }
  function changeBrief(value: string) {
    if (historyPreview || (mainWorkspace && isSavedCoverTask(selected))) {
      if (busy || uncertain || pending || requestGate.current) return;
      // Editing a saved brief forks a new draft. Never mutate the receipt or
      // reuse its confirmation, material handles or payment keys.
      if (historyPreview && !previousDrafts.current.has(scenario)) previousDrafts.current.set(scenario, captureDraft());
      if (historyPreview) { setMaterials([]); nextImageNumber.current = 1; setRatio(historyPreview.ratio); }
      setHistoryPreview(null); setSelected(null); setBinding(null); setAnalysisBinding(null);
      setReviewDraft(null); setConfirmed(null); setRecoverable(null); setRecoveryIssue(null);
      setManualTitle(false); setTitle(""); setNotice(""); setPreviewError("");
      currentRequest.current = null; confirmationRequest.current = null;
    }
    setText(value); bump();
  }
  function restorePreviousDraft() {
    const previous = previousDrafts.current.get(scenario);
    if (!previous || busy || pending || uncertain || requestGate.current) return;
    previousDrafts.current.delete(scenario);
    setHistoryPreview(null); restoreDraft(scenario, previous);
  }
  function newDraft() {
    if (busy) return;
    if (historyPreview) { setHistoryPreview(null); return; }
    setSelected(null); setBinding(null); setAnalysisBinding(null); setReviewDraft(null); setConfirmed(null); setPreviewError(""); currentRequest.current = null;
    editorRevision.current += 1; setNotice("已回到新封面草稿，可继续修改文案、图片和标题。");
  }

  let blockedReason = "";
  let waitingForBrief = false;
  if (!draftReady) blockedReason = "正在打开编辑器。";
  else if (uncertain) blockedReason = "原任务结果尚未确认，请先查询原任务，避免重复费用。";
  else if (scenario === "background" && !materials.length) blockedReason = "请添加一张背景图片，再输入文案或封面标题。";
  else if (scenario === "reference" && !materials.length) blockedReason = "请添加至少一张参考封面，再输入新封面的文案。";
  else if (!text.trim() && !title.trim()) {
    waitingForBrief = true;
    blockedReason = scenario === "product" ? "请先填写商品介绍。" : "请先填写文案或封面标题。";
  }
  else if (materials.some((item) => item.status === "uploading")) blockedReason = "图片正在上传，请稍候。";
  else if (materials.some((item) => item.status === "failed")) blockedReason = "请移除上传失败的图片后重新添加。";
  else if (scenario === "script" && (stylesLoading || stylesError || !styleChoices.some(item => item.styleKey === styleKey))) blockedReason = stylesError || (stylesLoading ? "正在读取画面风格。" : "原风格已不在可选目录，请重新选择。" );
  else if (!customComposition && materials.filter((item) => item.role !== "style_reference").length > 1) blockedReason = "请选择一张需要完整保留的图片，将其余图片设为参考配色和布局。";
  else if (!originalLayout && modelsState !== "ready") blockedReason = modelsError || "正在读取图片生成模型。";
  else if (!originalLayout && (!activeModel || !activeModel.available || !activeModel.priceReady)) blockedReason = activeModel?.message || "当前模型或价格尚未就绪，请选择其他模型。";
  else if (!originalLayout && resolution === "1K") blockedReason = "标准封面需要 2K 或 4K 底图，请提高生成清晰度。";
  else if (!originalLayout && activeModel?.resolutions.length && !activeModel.resolutions.includes(resolution)) blockedReason = "当前模型不支持所选清晰度，请重新选择。";
  else if (!originalLayout && referenceCount && activeModel?.referenceSupport === false) blockedReason = "当前模型不支持参考图片，请更换模型或调整图片用途。";
  else if (!originalLayout && referenceCount && activeModel && activeModel.maxReferences !== null && referenceCount > activeModel.maxReferences) blockedReason = "参考图片数量超过当前模型限制，请调整图片用途或数量。";
  else if (freshBinding && ["needs_input", "failed"].includes(freshBinding.result.status)) blockedReason = freshBinding.result.error || "请补充或调整材料后重新准备方案。";
  const needsEstimate = mainWorkspace && !freshBinding && !selected && !confirmed && !blockedReason
    && !(originalLayout && referenceCount === 0 && manualTitle && title.trim());
  const estimateKey = needsEstimate ? JSON.stringify([scenario, fingerprint, materialRevision, quoteRevision]) : "";
  useEffect(() => {
    if (!estimateKey) return;
    const abort = new AbortController();
    const timeout = window.setTimeout(async () => {
      const { ratio: outputRatio, ...input } = editorInputs;
      const payload = { ...input, schemaVersion: "cover-prepare/1", outputRatio, materialRevision, clientRequestId: uuid(),
        modelId: input.modelId || undefined, manualTitle: input.manualTitle?.trim() ? input.manualTitle : undefined };
      const deadline = window.setTimeout(() => abort.abort("timeout"), 15000);
      try {
        const response = await fetch("/api/cover-workbench/prepare", { method: "POST", signal: abort.signal,
          headers: { Authorization: `Bearer ${identity.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ quoteOnly: true, materials: payload }) });
        const data = await response.json() as Pick<PreparedCover, "error" | "quote">;
        const analysis = data.quote?.analysis;
        if (!response.ok || !analysis?.modelId || !data.quote?.image?.ready || data.quote.image.amount == null
          || !(analysis.policy === "actual_usage" && analysis.amount === null
            || analysis.policy === "reuse_completed_analysis" && analysis.amount === 0)) {
          throw new Error(data.error || "无法核对拆解费用，请重试。");
        }
        if (!abort.signal.aborted) setEstimate({ key: estimateKey, quote: data.quote });
      } catch (cause) {
        if (!abort.signal.aborted || abort.signal.reason === "timeout") setEstimate({ key: estimateKey,
          error: abort.signal.aborted ? "核价超时，请重试。" : message(cause, "核价失败，请重试。") });
      } finally { window.clearTimeout(deadline); }
    }, 480);
    return () => { window.clearTimeout(timeout); abort.abort(); };
  }, [estimateKey, editorInputs, materialRevision, identity.token]);
  const currentEstimate = estimateKey && estimate?.key === estimateKey ? estimate : undefined;
  const fee = confirmed?.quote || freshBinding?.result.quote || currentEstimate?.quote;
  const imageAmount = fee?.image?.amount;
  const feeText = originalLayout && referenceCount === 0 && manualTitle && title.trim() ? "仅保存排版，无模型调用费用" : originalLayout ? "不生成新图片；分析费用以确认方案为准"
    : fee?.image?.unit === "credits" ? `图片 ${imageAmount ?? "待确认"} 积分` : imageAmount != null ? `图片${freshBinding ? "" : "预计"} ¥${Number(imageAmount).toFixed(2)}` : "准备方案后确认生成";
  const chargedAnalysis = freshBinding?.result.analysisBilling?.creditsCharged;
  const analysisFeeText = typeof chargedAnalysis === "number" && chargedAnalysis > 0 ? `内容分析已计费 ${chargedAnalysis} 积分；编辑方案不重复收费`
    : originalLayout && referenceCount === 0 && manualTitle && title.trim() ? "直接使用已填写的标题"
    : ["plan_ready", "review_ready"].includes(freshBinding?.result.status || "") ? "原任务分析已完成，编辑和确认方案不重复分析"
    : fee?.analysis?.amount === 0 ? "本次无需付费分析"
    : fee?.analysis?.amount != null ? `内容分析 ${fee.analysis.amount} 积分`
      : "内容分析按实际用量计费，无法预先确定总额";
  const processText = busy === "preparing" ? "正在准备制作方案" : busy === "analyzing" ? "正在分析文案与图片"
    : busy === "generating" ? "正在生成画面并完成排版" : busy === "rendering" ? "正在保存排版" : busy === "downloading" ? "正在准备当前版本下载"
      : selected?.status === "unknown" || uncertain ? "结果尚未确认" : selected?.status === "running" ? "任务处理中"
        : isSavedCoverTask(selected) ? dirty ? "有未保存的排版修改" : "已保存，可下载"
          : selected?.status === "done" || selected?.status === "display_pending" ? "画面已生成，成品保存尚未确认"
            : freshBinding?.result.status === "review_ready" ? "拆解已完成，等待你确认方案" : "添加内容后开始拆解";
  return {
    text, materials, scenario, setScenario, imageMode, setImageMode, customComposition, inactiveImageCount: scenario === "script" ? storedMaterials.length : 0,
    styleKey, ratio, modelId, resolution, models, modelsState, modelsError, activeModel,
    styleChoices, stylesLoading, stylesError, reloadStyles,
    title, titleStyle, selected, historyPreview, results, historyOpen, historyBusy, historyError, historyNext,
    savePrompt, exportStatus, dismissExportStatus: () => setExportStatus(null),
    previewUrl, backgroundUrl, previewError, renderedPreviewUrl: currentRenderedPreviewUrl, previewBusy, renderedPreviewError, originalMaterial, originalLayout, nativeSelected, editableSelected, dirty,
    generatedOverlayLayout, canApplyAutomaticLayout, applyAutomaticLayout,
    busy, notice, error, uncertain, pending, recoverable, draftReady, blockedReason, waitingForBrief, freshBinding, feeText, analysisFeeText, processText, originalOrderDisplay,
    analysisModelName: fee?.analysis?.modelName || "",
    estimate: currentEstimate?.quote, estimating: Boolean(needsEstimate && !currentEstimate),
    estimateError: currentEstimate?.error, retryEstimate: () => retryEstimate(n => n + 1),
    analysisIssue: freshBinding?.result.analysisIssue || recoveryIssue || null,
    reviewDraft, confirmed, changeReviewDraft, confirmAndGenerate, pairedRatio, prepareOtherOrientation, pairStep,
    reviewReady: freshBinding?.result.status === "review_ready" && Boolean(reviewDraft),
    resetReviewDraft: () => { if (freshBinding?.result.analysis) changeReviewDraft(reviewDraftFromAnalysis(freshBinding.result.analysis)); },
    analysis: visibleAnalysisBinding?.analysis || null,
    layoutPlan: visibleAnalysisBinding?.layoutPlan || null,
    setText: changeBrief, restorePreviousDraft, editLayout, hasPreviousDraft: previousDrafts.current.has(scenario),
    updateProductionSettings,
    setStyleKey: (value: CoverVisualStyle) => { void updateProductionSettings({ styleKey: value }); },
    setRatio: (value: CoverOutputRatio) => { void updateProductionSettings({ ratio: value }); },
    setModelId: (value: string) => { void updateProductionSettings({ modelId: value }); },
    setResolution: (value: string) => { if (["1K", "2K", "4K"].includes(value)) void updateProductionSettings({ resolution: value as CoverResolution }); },
    changeTitle, changeTitleStyle, addFiles, removeMaterial, changeRole, reloadModels,
    primaryAction, recover, findLastAnalysis, restorePrepared, saveOrDownload, openHistory, newDraft, refreshHistory, setHistoryOpen,
  };
}
