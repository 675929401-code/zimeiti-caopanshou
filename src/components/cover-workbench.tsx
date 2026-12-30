"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Clapperboard, ClipboardPaste, Download, FileText, History, ImagePlus, Images, List, Loader2, RefreshCw, Save, ShoppingBag, Sparkles, Type, X, ZoomIn } from "lucide-react";
import { ModelBadge } from "@/components/model-badge";
import { resolveModelBadgeAppearance } from "@/lib/model-brand";
import { AppScopedLink } from "@/components/app-scoped-link";
import { UserThemeSwitcher } from "@/components/user-theme-switcher";
import { SubPageHeader } from "@/components/sub-page-header";
import { useApp } from "@/contexts/app-context";
import { resolveWorkbenchIdentity, type WorkbenchIdentity } from "@/lib/workbench-user-storage";
import {
  COVER_CREATION_SCENARIOS, coverMaterialLabels, coverOutputSizes, isSavedCoverTask, useCoverWorkbench,
  type CoverCreationScenario, type CoverMaterialRole, type CoverOutputRatio,
} from "./cover-workbench-client";
import styles from "./cover-workbench.module.css";
import { recommendCoverSettings } from "./cover-workbench-recommendation";
import { CoverStylePicker } from "./cover-style-picker";
import { CoverEdition, StyleSample } from "./cover-edition";
import { CoverDetails, CoverDownloadFallback, CoverRecentRail, CoverHistoryLibrary, CoverZoomPreview, type CoverPreview } from "./cover-result-gallery";
import { CoverHistoryReview, CoverPlanReview, COVER_REVIEW_MATERIAL_ROLE_LABELS, coverReviewedMaterialUsage, coverReviewMaterialRoleEditorId } from "./cover-plan-review";

import scriptExample from "@/assets/cover-examples/script.webp";
import productExample from "@/assets/cover-examples/product.webp";
import referenceExample from "@/assets/cover-examples/reference.webp";
import backgroundExample from "@/assets/cover-examples/background.webp";

const ratios: CoverOutputRatio[] = ["16:9", "4:3", "3:4", "9:16"];
const scenarios: { key: CoverCreationScenario; icon: typeof FileText; hint: string }[] = [
  { key: "script", icon: Clapperboard, hint: "口播文案配图" },
  { key: "product", icon: ShoppingBag, hint: "用场景展示卖点" },
  { key: "reference", icon: Images, hint: "参考素材重新构图" },
  { key: "background", icon: ImagePlus, hint: "上传原图，只加标题" },
];
function CoverPlanOutline({ mode, preserve }: { mode: CoverCreationScenario; preserve: boolean }) {
  const visual = preserve ? "保留原图，安排标题和留白"
    : mode === "reference" ? "结合参考素材安排主体和构图"
    : mode === "product" ? "设计商品特写与使用场景" : "确定主体、动作和场景";
  return <section className={styles.planOutline} aria-label="拆解方案">
    <div className={styles.reviewBar}>
      <h2 className={styles.reviewHeading}><Sparkles size={16} aria-hidden="true" />拆解方案</h2>
      <span>待拆解</span>
    </div>
    <dl>
      <div><dt><Type aria-hidden="true" size={17} />封面标题</dt><dd>从原文中提炼一句标题</dd></div>
      <div><dt><List aria-hidden="true" size={17} />{mode === "product" ? "商品卖点" : "文案要点"}</dt><dd>{mode === "product" ? "梳理商品特点和使用需求" : "提取关键信息和核心观点"}</dd></div>
      <div><dt><Images aria-hidden="true" size={17} />{preserve ? "标题排版" : "画面构想"}</dt><dd>{visual}</dd></div>
    </dl>
  </section>;
}

function CoverModePicker({ value, disabled, onSelect }: {
  value: CoverCreationScenario; disabled: boolean; onSelect: (key: CoverCreationScenario) => void;
}) {
  return <nav className={styles.toolbox} aria-label="封面制作方式">
    <h2>创作模式</h2>
    {scenarios.map(({ key, icon: ModeIcon, hint }) =>
      <button key={key} type="button" data-scenario={key} disabled={disabled} aria-pressed={key === value}
        aria-label={COVER_CREATION_SCENARIOS[key].label} aria-describedby={`cover-method-${key}`} onClick={() => onSelect(key)}>
        <span className={styles.modeArtwork}><ModeIcon size={21} strokeWidth={1.75} /></span>
        <span><strong>{COVER_CREATION_SCENARIOS[key].label}</strong><small id={`cover-method-${key}`}>{hint}</small></span>
      </button>)}
  </nav>;
}

const coverExamples = {
  script: { src: scriptExample.src, title: "小狗在湿长椅旁停下，望着我", ratio: "16:9" },
  product: { src: productExample.src, title: "午后的一束暖香", ratio: "4:3" },
  reference: { src: referenceExample.src, title: "山丘上的夏天", ratio: "3:4" },
  background: { src: backgroundExample.src, title: "春日花事", ratio: "9:16" },
} satisfies Record<CoverCreationScenario, { src: string; title: string; ratio: CoverOutputRatio }>;

type CoverProgressState = "pending" | "active" | "complete" | "skipped" | "blocked";
type CoverProgressInput = Pick<ReturnType<typeof useCoverWorkbench>, "busy" | "selected" | "analysis" | "uncertain" | "originalLayout" | "error" | "freshBinding">;

function hasSavedCover(workbench: Pick<CoverProgressInput, "selected">) {
  return isSavedCoverTask(workbench.selected);
}

function coverProgressFor(workbench: CoverProgressInput, pendingPhase?: NonNullable<ReturnType<typeof useCoverWorkbench>["pending"]>["phase"]): { steps: [CoverProgressState, CoverProgressState]; summary: string } {
  const { busy, selected, analysis, uncertain, error, freshBinding } = workbench;
  const analyzed = analysis?.status === "ready";
  if (uncertain && pendingPhase) {
    if (pendingPhase === "generation") return { steps: ["complete", "blocked"], summary: "原单的生图或保存状态待核对。" };
    if (pendingPhase === "confirmation" || pendingPhase === "review") return { steps: ["complete", "blocked"], summary: "原单的方案确认状态待核对。" };
    return { steps: ["blocked", "pending"], summary: "原单的内容拆解状态待核对。" };
  }
  if (uncertain || selected?.status === "unknown") return { steps: [analyzed ? "complete" : "blocked", "blocked"], summary: "查询原任务状态，不会重复提交。" };
  if (busy === "preparing") return { steps: ["active", "pending"], summary: "正在核对拆解费用。" };
  if (busy === "analyzing") return { steps: ["active", "pending"], summary: "正在拆解内容。" };
  if (busy === "generating" || busy === "rendering" || selected?.status === "running") return { steps: ["complete", "active"], summary: "正在制作封面。" };
  if (hasSavedCover(workbench)) return { steps: ["complete", "complete"], summary: "封面已保存，可检查并下载。" };
  if (error) return { steps: analyzed ? ["complete", "blocked"] : ["blocked", "pending"], summary: "请根据提示调整材料或查询原任务。" };
  if (freshBinding?.result.status === "review_ready") return { steps: ["complete", "pending"], summary: "拆解完成，可编辑方案或直接生成。" };
  return { steps: ["pending", "pending"], summary: "填写内容并拆解，再生成封面。" };
}

export function CoverWorkbench({ mainWorkspace = false }: { mainWorkspace?: boolean }) {
  const { state } = useApp();
  const identity = resolveWorkbenchIdentity(state.auth);
  if (!identity) return (
    <div data-cover-workbench="" className={`secondary-workbench ${styles.root}`}>
      <SubPageHeader title="封面工作台" icon={<ImagePlus className="h-5 w-5" />} />
      <main className={styles.signedOut}>
        <ImagePlus size={38} aria-hidden="true" />
        <h2>登录后制作和管理封面</h2>
        <p>使用文案或图片制作封面，编辑标题并保存到自己的作品中。</p>
        <AppScopedLink href="/" data-workbench-action="primary" className={styles.primaryLink}>返回主页登录</AppScopedLink>
      </main>
    </div>
  );
  return <AccountCoverWorkbench key={identity.userId} identity={identity} mainWorkspace={mainWorkspace} />;
}

function AccountCoverWorkbench({ identity, mainWorkspace }: { identity: WorkbenchIdentity; mainWorkspace: boolean }) {
  const workbench = useCoverWorkbench(identity, mainWorkspace);
  const upload = useRef<HTMLInputElement>(null);
  const briefInput = useRef<HTMLTextAreaElement>(null);
  const readingClipboard = useRef(false);
  const [pasteHint, setPasteHint] = useState("");
  useEffect(() => {
    if (!pasteHint) return;
    const timer = window.setTimeout(() => setPasteHint(""), 4500);
    return () => window.clearTimeout(timer);
  }, [pasteHint]);
  const stage = useRef<HTMLDivElement>(null);
  const editorBody = useRef<HTMLDivElement>(null);
  const reviewAnchor = useRef<HTMLHeadingElement>(null);
  const focusNextReview = useRef(false);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(300);
  const [thumbnail, setThumbnail] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [railSelecting, setRailSelecting] = useState(false);
  const [pairRequested, setPairRequested] = useState(false);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const [reviewActionHost, setReviewActionHost] = useState<HTMLDivElement | null>(null);
  const [zoomItem, setZoomItem] = useState<CoverPreview | null>(null);
  const [dragging, setDragging] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<"plan" | "result">("plan");
  const [reviewEditing, setReviewEditing] = useState(false);
  useEffect(() => { if (workbench.reviewReady) { setWorkspaceTab("plan"); setReviewEditing(false); } }, [workbench.reviewReady, workbench.freshBinding?.result.operationId]);
  useEffect(() => {
    if (mainWorkspace && workbench.reviewReady && focusNextReview.current) {
      focusNextReview.current = false;
      reviewAnchor.current?.focus({ preventScroll: true });
      reviewAnchor.current?.scrollIntoView({ block: "nearest" });
    }
  }, [mainWorkspace, workbench.reviewReady, workbench.freshBinding?.result.operationId]);
  useEffect(() => { if (workbench.selected) { setWorkspaceTab("result"); } }, [workbench.selected]);
  const historyPanel = useRef<HTMLElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const { historyOpen, setHistoryOpen } = workbench;
  const browsing = mainWorkspace && historyOpen;
  useEffect(() => {
    const dialog = drawer.current;
    if (!browsing || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [browsing]);
  function showLibrary() {
    setRailSelecting(false); setSelecting(false); setHistoryOpen(true);
    historyTrigger.current?.focus({ preventScroll: true });
  }
  function closeLibrary() {
    setSelecting(false); setHistoryOpen(false);
    historyTrigger.current?.focus({ preventScroll: true });
  }
  const showEditableBackground = Boolean(workbench.selected ? workbench.editableSelected && workbench.dirty && workbench.backgroundUrl : workbench.originalLayout && workbench.originalMaterial?.previewUrl);
  const imageUrl = workbench.renderedPreviewUrl || (workbench.generatedOverlayLayout && workbench.dirty ? undefined : showEditableBackground
    ? workbench.selected ? workbench.backgroundUrl : workbench.originalMaterial?.previewUrl
    : workbench.previewUrl);
  const canEdit = workbench.draftReady && (!workbench.selected || workbench.editableSelected);
  const savedCover = hasSavedCover(workbench);
  const historyPreview = workbench.historyPreview;
  const completedCover = mainWorkspace && savedCover && !workbench.uncertain;
  const manualLayoutAvailable = !workbench.selected && workbench.originalLayout && Boolean(workbench.originalMaterial?.assetId);
  const visibleScenario = workbench.originalOrderDisplay?.scenario || workbench.scenario;
  const modeResults = mainWorkspace ? workbench.results.filter(task => task.creationScenario === visibleScenario) : workbench.results;
  const savedResults = modeResults.filter(isSavedCoverTask);
  const example = coverExamples[visibleScenario];
  const exampleMode = COVER_CREATION_SCENARIOS[visibleScenario].label;
  const output = coverOutputSizes[workbench.ratio];
  const previewOutput = workbench.selected && !workbench.editableSelected
    ? { width: workbench.selected.outputWidth || workbench.selected.renderPlan?.outputSpec?.width || coverOutputSizes[workbench.selected.ratio].width,
      height: workbench.selected.outputHeight || workbench.selected.renderPlan?.outputSpec?.height || coverOutputSizes[workbench.selected.ratio].height }
    : output;
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const resize = () => {
      const finished = mainWorkspace && savedCover;
      const inset = finished ? 12 : mainWorkspace ? 20 : 48;
      const width = Math.max(1, node.clientWidth - inset);
      const height = Math.max(1, node.clientHeight - inset);
      const aspect = previewOutput.width / previewOutput.height;
      const fit = Math.min(width, height * aspect);
      // Keep the artwork at its own aspect ratio, even when the panel changes shape.
      const limit = finished ? previewOutput.width : mainWorkspace
        ? Math.min(aspect > 1 ? 760 : 475, width * .98, 640 * aspect)
        : aspect > 1 ? 620 : 430;
      setCanvasWidth(Math.min(thumbnail ? 160 : limit, fit));
    };
    const observer = new ResizeObserver(resize);
    observer.observe(node); resize();
    return () => observer.disconnect();
  }, [previewOutput.width, previewOutput.height, thumbnail, mainWorkspace, browsing, savedCover]);
  useEffect(() => {
    if (!historyOpen || mainWorkspace) return;
    const close = (event: KeyboardEvent) => {
      if (event.defaultPrevented || workbench.savePrompt || workbench.busy || zoomItem) return;
      if (event.key === "Escape") {
        setHistoryOpen(false); historyTrigger.current?.focus();
      }
      if (event.key === "Tab") {
        const controls = [...(historyPanel.current?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]') || [])];
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [historyOpen, mainWorkspace, selecting, setHistoryOpen, workbench.savePrompt, workbench.busy, zoomItem]);

  const openSaved: typeof workbench.openHistory = task => {
    setThumbnail(false); setPairRequested(false);
    workbench.openHistory(task);
    if (mainWorkspace && isSavedCoverTask(task)) setHistoryOpen(false);
    if (editorBody.current) editorBody.current.scrollTop = 0;
    if (!browsing) previewHeading.current?.focus({ preventScroll: true });
  };

  const OptionalEditor = mainWorkspace ? "section" : "details";
  const OptionalEditorHeading = mainWorkspace ? "h3" : "summary";
  const previewTitle = workbench.selected?.title || workbench.title || "封面预览";
  const progress = coverProgressFor(workbench, mainWorkspace ? workbench.pending?.phase : undefined);
  const currentStep = progress.steps.findIndex(step => step !== "complete" && step !== "skipped");
  const previewUnconfirmed = workbench.previewBusy || Boolean(workbench.renderedPreviewError);
  const canSave = Boolean(workbench.title.trim() && (workbench.editableSelected || manualLayoutAvailable));
  const canDownload = savedCover || manualLayoutAvailable && canSave;
  const selectedModelMissing = Boolean(workbench.modelId && !workbench.activeModel && workbench.modelsState === "ready");
  const resolutions = workbench.activeModel?.resolutions.length ? workbench.activeModel.resolutions : ["2K"];
  const processing = Boolean(workbench.busy);
  const emptyPreviewMessage = workbench.previewError || (
    mainWorkspace && workbench.uncertain && workbench.pending?.phase !== "generation" ? (["confirmation", "review"].includes(workbench.pending?.phase || "") ? "原方案确认状态待核对。" : "原任务的拆解结果待核对。")
    : workbench.uncertain || workbench.selected?.status === "unknown" ? "成品交付待确认，请查询原任务。"
    : workbench.selected?.status === "done" && !savedCover ? "画面已生成，封面保存尚未确认；原费用记录已保留。"
    : savedCover && !imageUrl ? "正在读取封面原图…"
    : processing ? workbench.processText
    : workspaceTab === "plan" ? "点击「拆解内容」，即可查看并编辑方案。" : "确认方案并生成后，在这里查看封面成品。"
  );
  const originalOrder = historyPreview ? null : workbench.originalOrderDisplay;
  const viewingSavedBrief = Boolean(historyPreview || completedCover);
  const brief = historyPreview ? historyPreview.briefText || "" : workbench.text;
  const pairAvailable = mainWorkspace && !workbench.originalLayout && !originalOrder;
  const pair = pairAvailable && pairRequested && (workbench.ratio === "4:3" || workbench.ratio === "3:4");
  const imageQuote = (workbench.freshBinding?.result.quote || workbench.estimate)?.image;
  const pairTotal = typeof imageQuote?.amount === "number" && imageQuote.ready
    ? imageQuote.unit === "credits" ? `${Number((imageQuote.amount * 2).toFixed(4))} 积分` : `¥${(imageQuote.amount * 2).toFixed(2)}`
    : "";
  const analysisPrice = originalOrder ? workbench.confirmed?.originalAnalysisBilling?.creditsCharged
    : workbench.freshBinding?.result.analysisBilling?.creditsCharged ?? (workbench.confirmed?.quote || workbench.freshBinding?.result.quote)?.analysis?.amount;
  const showPreparedUsagePricing = !originalOrder && !workbench.confirmed && analysisPrice == null
    && (workbench.freshBinding?.result.status === "prepared" || workbench.estimate)
    && (workbench.freshBinding?.result.quote || workbench.estimate)?.analysis?.policy === "actual_usage";
  const queryInsteadOfPreparing = mainWorkspace && !originalOrder && workbench.uncertain && Boolean(workbench.pending);
  const uploading = workbench.materials.some(asset => asset.status === "uploading");
  const inputsLocked = Boolean(historyPreview || originalOrder) || processing || workbench.uncertain || Boolean(workbench.confirmed) || uploading || !workbench.draftReady;
  const briefLocked = viewingSavedBrief ? (processing || uploading || !workbench.draftReady || workbench.uncertain || Boolean(workbench.pending)) : inputsLocked;
  const reviewedComposition = workbench.customComposition && Boolean(workbench.analysis && workbench.reviewDraft);
  const focusMaterialRole = (assetId: string, imageNumber: number) => {
    if (inputsLocked) return;
    setReviewEditing(true);
    setWorkspaceTab("plan");
    requestAnimationFrame(() => {
      const editor = document.getElementById(coverReviewMaterialRoleEditorId(assetId, imageNumber));
      editor?.scrollIntoView({ block: "center", behavior: "auto" });
      editor?.focus({ preventScroll: true });
    });
  };
  const scenario = COVER_CREATION_SCENARIOS[workbench.scenario];
  const acceptsImages = workbench.scenario !== "script";
  const canAddImages = !historyPreview && acceptsImages && !inputsLocked && workbench.materials.length < 3;
  const animationStyle = workbench.scenario === "script";
  const showImageMode = workbench.scenario === "product" && workbench.materials.length > 0;
  const firstImageNumber = workbench.materials[0]?.imageNumber || 1;
  const secondImageNumber = workbench.materials[1]?.imageNumber || firstImageNumber + 1;
  const thirdImageNumber = workbench.materials[2]?.imageNumber || secondImageNumber + 1;
  const analysisIssue = workbench.analysisIssue;
  const buttonText = workbench.busy === "preparing" ? "准备拆解中…" : workbench.busy === "analyzing" ? "拆解内容中…"
    : workbench.reviewReady ? "拆解已完成" : mainWorkspace ? workbench.estimating ? "核对费用中…" : manualLayoutAvailable && workbench.title.trim() && !workbench.freshBinding ? "保存排版" : "拆解内容" : workbench.freshBinding ? "确认费用并拆解" : "下一步：拆解内容";
  const processingNote = workbench.originalLayout
    ? `完整保留“${workbench.originalMaterial?.name || "背景图片"}”，自动提炼标题并完成中文排版。`
    : workbench.customComposition && workbench.materials.length > 0 ? "按文案中的制作要求组合图片，生成新画面，再自动完成中文标题排版。图片用途是补充提示，文案中的明确要求优先。"
      : workbench.scenario === "product" ? "根据商品介绍制作创意商品画面，并自动完成标题排版；添加真实照片后，可选择智能合成或保留原图。"
        : "标题取自口播。生成后请核对封面文字。";

  const currentSettings = { styleKey: workbench.styleKey, modelId: workbench.modelId, resolution: workbench.resolution, ratio: workbench.ratio };
  const recommendation = mainWorkspace && !viewingSavedBrief && workbench.reviewReady && workbench.reviewDraft && !originalOrder && !workbench.confirmed
    ? recommendCoverSettings({ plan: workbench.reviewDraft, scenario: workbench.scenario, originalLayout: workbench.originalLayout,
      current: currentSettings, models: workbench.models, styles: workbench.styleChoices, assetCount: workbench.materials.length, source: workbench.originalMaterial }) : null;
  const matchesRecommendation = recommendation && (Object.keys(currentSettings) as (keyof typeof currentSettings)[]).every(key => recommendation.settings[key] === currentSettings[key]);
  const hasReview = Boolean(workbench.analysis && workbench.reviewDraft);
  const sheetVisible = mainWorkspace && Boolean(historyPreview || hasReview || originalOrder || analysisIssue || workbench.pending || workbench.busy === "analyzing");
  // Examples are a separate, empty-editor state. Never print draft text on a stock image.
  const waitingForCover = mainWorkspace && !imageUrl && !workbench.selected && !originalOrder
    && !processing && !workbench.uncertain && !workbench.previewError && !workbench.error && !analysisIssue;
  const showingExample = waitingForCover && !brief.trim() && !workbench.materials.length && !sheetVisible;
  const showingDraft = waitingForCover && !showingExample;
  const previewLabel = savedCover ? "封面成品" : showingExample ? "封面示例"
    : manualLayoutAvailable ? workbench.renderedPreviewUrl ? "排版预览" : "原图预览" : "封面预览";
  const draftHint = workbench.reviewReady ? `核对拆解方案后点击「${pair ? "生成 2 张" : "生成封面"}」，成品将在这里显示。`
    : workbench.pending ? "请先查看上次的制作进度。"
    : visibleScenario === "background" ? "上传一张底图，再输入标题或文案。保留原图，只调整文字排版。"
    : visibleScenario === "reference" ? (workbench.materials.length ? "说明每张图片要保留的细节，再拆解文案、重新构图。" : "添加参考图，说明要借鉴的构图、色彩或主体。")
    : visibleScenario === "product" ? (workbench.materials.length ? "拆解商品卖点，再结合实拍图设计新的使用场景。" : "写下商品名称、用途和特点。上传实拍图可参考商品外观。")
    : "先拆解口播文案，核对标题和画面构想后再生成。";
  const centerPaste = animationStyle && !brief && !sheetVisible;
  async function pasteBrief(trigger: HTMLButtonElement) {
    const input = briefInput.current;
    if (!input || input.disabled || readingClipboard.current) return;
    const { value, selectionStart: start, selectionEnd: end } = input;
    const unchanged = () => trigger.isConnected && !input.disabled && input.value === value
      && input.selectionStart === start && input.selectionEnd === end;
    readingClipboard.current = true;
    setPasteHint("");
    let text: string;
    try {
      text = (await navigator.clipboard.readText()).replace(/\r\n?/g, "\n");
    } catch {
      if (unchanged()) {
        input.focus();
        setPasteHint("无法读取剪贴板，请按 Ctrl + V 粘贴");
      }
      return;
    } finally {
      readingClipboard.current = false;
    }
    // A browser permission prompt may outlive the draft that requested it.
    if (!unchanged()) return;
    input.focus();
    if (!text.trim()) return setPasteHint("剪贴板里没有文字，请先复制文案");
    const next = value.slice(0, start) + text + value.slice(end);
    if (next.length > input.maxLength) return setPasteHint("粘贴后超过 20,000 字，请缩短文案");
    if (next !== value) workbench.setText(next);
    requestAnimationFrame(() => {
      if (input.isConnected && input.value === next && document.activeElement === input) {
        input.setSelectionRange(start + text.length, start + text.length);
      }
    });
  }
  const pasteControl = mainWorkspace && !briefLocked && !viewingSavedBrief && (
    <button key={visibleScenario} type="button" className={centerPaste ? styles.paperPrompt : styles.pasteBrief}
      aria-label="粘贴文案" title="粘贴文案" aria-controls="cover-workbench-text"
      onClick={event => void pasteBrief(event.currentTarget)}>
      <span><ClipboardPaste size={centerPaste ? 25 : 16} strokeWidth={1.65} aria-hidden="true" /></span>
      {centerPaste && <strong>粘贴文案</strong>}
    </button>
  );
  const isAnalyzing = workbench.busy === "analyzing";
  const emptyReviewText = isAnalyzing ? "正在整理标题、文案要点和画面构想…"
    : workbench.freshBinding?.result.status === "prepared" ? "确认拆解后，方案会显示在这里。"
    : workbench.uncertain ? "正在等待原任务的拆解结果。" : "拆解后，这里会显示封面标题、文案要点和画面构想。";
  function chooseScenario(next: CoverCreationScenario) {
    if (mainWorkspace) {
      if (next !== workbench.scenario) {
        setPairRequested(false); setRailSelecting(false);
        setShowStyles(false);
        setThumbnail(false);
        setSelecting(false);
        setWorkspaceTab("plan");
        workbench.dismissExportStatus();
        if (editorBody.current) editorBody.current.scrollTop = 0;
      }
    }
    workbench.setScenario(next);
  }
  const modeNavigation = mainWorkspace ? <CoverModePicker value={visibleScenario} onSelect={chooseScenario}
    disabled={processing || uploading || !workbench.draftReady} /> : (
      <nav className={styles.scenarios} aria-label="封面制作方式">
        {scenarios.map(({ key, icon: Icon }) => <button type="button" key={key} data-scenario={key}
          aria-label={COVER_CREATION_SCENARIOS[key].label} aria-pressed={visibleScenario === key}
          disabled={processing || uploading || !workbench.draftReady} onClick={() => chooseScenario(key)}>
          <span className={styles.scenarioIcon}><Icon size={19} aria-hidden="true" /></span>
          <span><strong>{COVER_CREATION_SCENARIOS[key].label}</strong><small>{COVER_CREATION_SCENARIOS[key].description}</small></span>
          {visibleScenario === key && <Check size={15} className={styles.scenarioCheck} />}
        </button>)}
      </nav>
  );
  const workflow = (
      <div className={styles.workflow} aria-label="封面制作进度" aria-live="polite">
        <ol>{["拆解内容", "生成封面"].map((label, index) => {
          const state = progress.steps[index];
          const status = { complete: "已完成", active: "进行中", skipped: "无需执行", blocked: "待处理", pending: index === currentStep ? "当前步骤" : "" }[state];
          return <li key={label} data-state={state} aria-current={index === currentStep ? "step" : undefined}>
            <span className={styles.stepMarker} aria-hidden="true">{state === "complete" ? <Check size={12} /> : state === "skipped" ? "−" : index + 1}</span>
            <span>{label}</span>{status && <small>{status}</small>}
          </li>;
        })}</ol>
        {progress.steps.some(step => step !== "pending") && <p data-completed={savedCover || undefined}>{progress.summary}</p>}
      </div>
  );
  const reviewSection = <>
          {mainWorkspace && (hasReview || analysisIssue || workbench.pending || isAnalyzing || brief.trim()) && <div className={styles.reviewBar}>
            <h2 className={styles.reviewHeading} ref={reviewAnchor} tabIndex={-1}><Sparkles size={16} aria-hidden="true" />拆解方案</h2>
            {!historyPreview && !workbench.uncertain && !workbench.freshBinding && <button type="button"
              disabled={processing || uploading || !workbench.draftReady} onClick={() => {
                if (workbench.pending) void workbench.recover(true);
                else void workbench.findLastAnalysis();
              }}>
              <History size={14} aria-hidden="true" />
              {workbench.pending ? "打开本模式上次的制作方案" : "查询最近一次拆解"}
            </button>}
          </div>}
          {mainWorkspace && !hasReview && !analysisIssue && (isAnalyzing || workbench.pending || brief.trim()) && <div className={styles.reviewPlaceholder} role="status" aria-live="polite">
            {isAnalyzing ? <Loader2 size={18} aria-hidden="true" /> : <FileText size={18} aria-hidden="true" />}
            <span>{emptyReviewText}</span>
          </div>}
          {analysisIssue && <div className={styles.analysisIssue} role="alert">
            <strong>内容拆解未就绪</strong><p>{analysisIssue.message}</p>
          </div>}
          {workbench.analysis && workbench.reviewDraft && <CoverPlanReview actionHost={mainWorkspace && workbench.reviewReady && !workbench.uncertain ? reviewActionHost : null} editing={reviewEditing} onEditingChange={setReviewEditing} analysis={workbench.analysis} draft={workbench.reviewDraft}
            animationBrief={workbench.freshBinding?.result.style?.sceneBriefVersion === 1 ? { style: workbench.freshBinding.result.style.displayName!, ratio: workbench.ratio } : undefined}
            disabled={processing || workbench.uncertain} onChange={workbench.changeReviewDraft} onReset={workbench.resetReviewDraft}
            onGenerate={() => { void workbench.confirmAndGenerate(pair).finally(() => setPairRequested(false)); }}
            canGenerate={workbench.reviewReady && !workbench.blockedReason && (!pair || Boolean(pairTotal))}
            pair={pair} pairStep={workbench.pairStep}
            editableMaterialRoles={workbench.customComposition} feeText={pair ? pairTotal ? `合计 ${pairTotal}` : "待核价" : workbench.feeText} error={workbench.blockedReason} generating={workbench.busy === "generating"} confirmed={Boolean(workbench.confirmed)} completed={completedCover} />}
  </>;

  const settingDetails = (
    <>
      {(!mainWorkspace || originalOrder) && <div className={styles.currentSettings} aria-live="polite">
        <strong data-testid="cover-image-model-name">{originalOrder ? `原单生图模型：${originalOrder.modelName}` : workbench.originalLayout ? "原图添加标题 · 不生成新图片" : `生图模型：${workbench.activeModel?.name || "待选择"}`}</strong>
        <span>{originalOrder ? `${originalOrder.ratio || "原比例待查询"}${originalOrder.width && originalOrder.height ? ` · ${originalOrder.width}×${originalOrder.height}` : ""} · 1 张` : `${workbench.ratio} · ${output.width}×${output.height} · 1 张`}</span>
      </div>}
      {(!mainWorkspace || originalOrder || workbench.freshBinding?.result.status === "prepared") && <div className={styles.cost} data-testid="cover-image-fee"><span>{originalOrder ? "原单图片报价" : "图片费用"}</span><strong>{originalOrder?.imageFeeText || workbench.feeText}</strong></div>}
      {(originalOrder ? originalOrder.analysisModelName : workbench.analysisModelName) && <p className={styles.analysisFee} data-testid="cover-analysis-model-name">分析模型：{originalOrder?.analysisModelName || workbench.analysisModelName}</p>}
    </>
  );

  const displayRatio = historyPreview?.ratio || workbench.ratio;
  const modelField = (
              <select aria-label="图片生成模型" id="cover-workbench-model" value={historyPreview || workbench.originalLayout ? "saved" : workbench.modelId} disabled={inputsLocked || workbench.originalLayout || workbench.modelsState === "loading"}
                onChange={(event) => workbench.setModelId(event.target.value)}>
                {(historyPreview || workbench.originalLayout) && <option value="saved">{historyPreview ? historyPreview.modelName || "未记录生成模型" : "保留原图，无需生图"}</option>}
                {!workbench.models.length && <option value="">{workbench.modelsState === "loading" ? "正在读取模型…" : "模型列表暂不可用"}</option>}
                {selectedModelMissing && <option value={workbench.modelId}>原模型已不在当前目录</option>}
                {workbench.models.map(model => {
                  const icon = mainWorkspace && resolveModelBadgeAppearance(model.name, model.avatarUrl).candidates[0]?.source;
                  return <option key={model.id} value={model.id}
                    style={icon ? { "--model-icon": `url(${JSON.stringify(icon)})` } as React.CSSProperties : undefined}>
                    {model.name}{!model.available ? "（暂不可用）" : ""}
                  </option>;
                })}
              </select>
  );
  const resolutionField = (
              <select aria-label="生成清晰度" id="cover-workbench-resolution" value={historyPreview || workbench.originalLayout ? "saved" : workbench.resolution} disabled={inputsLocked || workbench.originalLayout} onChange={(event) => workbench.setResolution(event.target.value)}>
                {(historyPreview || workbench.originalLayout) && <option value="saved">{historyPreview ? historyPreview.resolution || "未记录清晰度" : "原图清晰度"}</option>}
                {!resolutions.includes(workbench.resolution) && <option value={workbench.resolution} disabled={workbench.resolution === "1K"}>{workbench.resolution === "1K" ? "1K（不满足导出要求）" : `${workbench.resolution}（未声明）`}</option>}
                {resolutions.map((resolution) => <option value={resolution} key={resolution} disabled={resolution === "1K"}>{resolution === "1K" ? "1K（不满足导出要求）" : resolution}</option>)}
              </select>
  );
  const generationSettings = (
    <section aria-label="生成设置" className={styles.settings}>
      <div className={styles.settingsGroups}>
        <div>
          <label className={styles.fieldLabel} htmlFor="cover-workbench-style">画面风格</label>
          {animationStyle ? <CoverStylePicker choices={workbench.styleChoices} value={historyPreview ? historyPreview.renderPlan?.coverModeId || "" : workbench.styleKey} disabled={inputsLocked}
            loading={workbench.stylesLoading} error={workbench.stylesError} onChange={workbench.setStyleKey} onReload={() => void workbench.reloadStyles()} />
            : <p className={styles.small}>{workbench.originalLayout ? "保留原图，添加标题和排版。" : "根据素材与文案要求规划画面。"}</p>}
        </div>
        <div>
          <div className={styles.settingGrid}>
            <div><div className={styles.labelRow}><label className={styles.fieldLabel} htmlFor="cover-workbench-model">图片生成模型</label><button type="button" className={styles.textButton} disabled={inputsLocked || workbench.originalLayout || workbench.modelsState === "loading"} onClick={() => void workbench.reloadModels()} aria-label="刷新图片模型列表"><RefreshCw size={12} />刷新</button></div>
              {modelField}
            </div>
            <div className={styles.resolution}><label className={styles.fieldLabel} htmlFor="cover-workbench-resolution">生成清晰度</label>
              {resolutionField}
            </div>
          </div>
          {workbench.modelsState === "error" && <p className={styles.inlineError}>{workbench.modelsError} <button type="button" className={styles.textButton} onClick={() => void workbench.reloadModels()}>重新读取</button></p>}
        </div>
        <div>
          <span className={styles.fieldLabel}>封面尺寸</span>
          <div className={styles.ratios}>{ratios.map((ratio) => <button key={ratio} data-cover-ratio={ratio} type="button" data-workbench-control="choice" disabled={inputsLocked} aria-pressed={displayRatio === ratio}
            onClick={() => workbench.setRatio(ratio)}><span>{ratio}{displayRatio === ratio && <Check size={11} />}</span>
            <small>{coverOutputSizes[ratio].width}×{coverOutputSizes[ratio].height}</small></button>)}</div>
          {workbench.originalLayout && <p className={styles.small}>保留整张原图。</p>}
        </div>
      </div>

    </section>
  );

  const [showStyles, setShowStyles] = useState(false);
  const styleMenu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showStyles) return;
    function outside(event: PointerEvent) {
      if (!styleMenu.current?.contains(event.target as Node)) setShowStyles(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") { setShowStyles(false); styleMenu.current?.querySelector("button")?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [showStyles]);
  const styleLabel = workbench.styleChoices.find(s => s.styleKey === (historyPreview?.renderPlan?.coverModeId || workbench.styleKey))?.displayName;
  const settingsRow = mainWorkspace && <section aria-label="生成设置" className={styles.outputControls}>
    {!workbench.originalLayout && <>
      <div className={styles.modelLine}>
        <ModelBadge name={workbench.activeModel?.name || ""} avatarUrl={workbench.activeModel?.avatarUrl} className={styles.modelMark} />
        <div className={styles.engineField}>{modelField}<ChevronDown size={15} /></div>
      </div>
      <div className={styles.artDirection}>
        {animationStyle && <div ref={styleMenu} className={styles.styleSlot}
          onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setShowStyles(false); }}>
          <button type="button" data-testid="cover-style-menu" className={styles.styleChoice} disabled={inputsLocked} aria-expanded={showStyles}
            onClick={() => setShowStyles(!showStyles)}>
            <StyleSample styleKey={workbench.styleKey}/><span>{styleLabel || "画面风格"}</span><ChevronDown size={14}/>
          </button>
          {showStyles && <div className={styles.stylePop}>
            <CoverStylePicker choices={workbench.styleChoices} value={workbench.styleKey} disabled={inputsLocked}
              renderSample={key => <StyleSample styleKey={key} />}
              loading={workbench.stylesLoading} error={workbench.stylesError}
              onChange={key => { setShowStyles(false); styleMenu.current?.querySelector("button")?.focus({ preventScroll: true }); workbench.setStyleKey(key); }} onReload={() => void workbench.reloadStyles()} />
          </div>}
        </div>}
        <div className={styles.qualityField} data-unavailable={!resolutions.includes(workbench.resolution) || workbench.resolution === "1K" || undefined}>
          <label htmlFor="cover-workbench-resolution">清晰度</label>{resolutionField}<ChevronDown size={14}/>
        </div>
      </div>
      {workbench.modelsState === "error" && <button type="button" className={styles.textButton} onClick={() => void workbench.reloadModels()}>重读模型</button>}
    </>}
    <div className={styles.frameOptions} role="group" aria-label="封面尺寸" data-dual-option={pairAvailable || undefined}>
      {ratios.map(r => {
        const {width, height} = coverOutputSizes[r];
        const longer = Math.max(width, height);
        return <button key={r} type="button" data-cover-ratio={r} aria-pressed={!pair && displayRatio === r} disabled={inputsLocked}
          data-in-pair={pair && (r === "4:3" || r === "3:4") || undefined}
          title={`${width > height ? "横版" : "竖版"} · ${width} × ${height} px`} onClick={() => { setPairRequested(false); workbench.setRatio(r); }}>
          <i aria-hidden="true" style={{width: 18 * width / longer, height: 18 * height / longer}} />{r}
        </button>;
      })}
      {pairAvailable && <button type="button" aria-label="横竖双版 4:3 和 3:4" title="横版 1440×1080 和竖版 1080×1440，各生成一张"
        className={styles.pairChoice} aria-pressed={pair} disabled={inputsLocked}
        onClick={() => {
          setPairRequested(true);
          if (!["4:3", "3:4"].includes(workbench.ratio)) workbench.setRatio("4:3");
        }}>横竖双版</button>}
    </div>
  </section>;
  const sizeToggle = <button type="button" className={styles.feedSize} aria-pressed={thumbnail}
    onClick={() => setThumbnail(!thumbnail)}>{thumbnail ? "适应画布" : "看缩略图"}</button>;
  const downloadSelected = savedCover && !railSelecting && !(browsing && selecting) && (
    <button type="button" className={styles.saveOriginal} title={workbench.dirty ? "保存当前排版并选择保存位置" : "下载原图，选择保存位置"}
      disabled={!canDownload || processing || workbench.uncertain || previewUnconfirmed} onClick={() => void workbench.saveOrDownload(true)}>
      {workbench.busy === "downloading" ? <Loader2 size={16} className={styles.spinning}/> : <Download size={16} />}
      {workbench.busy === "downloading" ? "保存中…" : workbench.dirty ? "保存修改并另存为…" : "另存为…"}
    </button>
  );
  const suggestion = <>
        {recommendation && <div className={styles.planSettings} aria-label="方案推荐">
          <div><strong>方案推荐</strong>
            <p>{[recommendation.styleName, recommendation.modelName, recommendation.modelName && recommendation.settings.resolution, recommendation.settings.ratio].filter(Boolean).join(" · ")}</p>
            <small>{recommendation.reason}{!recommendation.usable ? "。当前目录未匹配到可用设置。" : recommendation.settings.styleKey !== workbench.styleKey ? "。切换风格后需重新确认拆解。" : "。"}</small>
          </div>
          {recommendation.usable && (matchesRecommendation ? <span className={styles.settingMatch}><Check size={14} />已匹配</span>
            : <button type="button" disabled={inputsLocked} className={styles.applyRecommendation} onClick={() => void workbench.updateProductionSettings(recommendation.settings)}>采用推荐</button>)}
        </div>}
  </>;
  const orderSummary = originalOrder && <section aria-label="原单信息（只读）">
              <h2>原单信息（只读）</h2>
              <p className={styles.help}>{workbench.uncertain ? "结果仍待确认。以下文案、模型和报价属于原确认单，本页只查询原任务。" : "以下为原确认方案。恢复原任务材料后可继续原单，当前草稿保留不变。"}</p>
              <label className={styles.fieldLabel} htmlFor="cover-original-text">原单文案与制作要求</label>
              <textarea id="cover-original-text" className={styles.brief} readOnly value={originalOrder.text}
                placeholder="原文尚未读取，请保留原单并继续查询。" />
              <div className={styles.settings}>
                <span className={styles.fieldLabel}>已确认标题</span>
                <p className={styles.small} style={{ whiteSpace: "pre-wrap" }}>{originalOrder.title || "原标题尚未读取"}{originalOrder.subtitle ? `\n${originalOrder.subtitle}` : ""}</p>
                <span className={styles.fieldLabel}>原单模型</span>
                <p className={styles.small} data-original-model-name>{originalOrder.modelName}</p>
                {!originalOrder.originalLayout && originalOrder.modelId && workbench.modelsState === "ready" && !workbench.models.some(model => model.id === originalOrder.modelId)
                  && <p className={styles.small}>原模型当前不在目录中，原单信息与报价仍保留；查询不会改用其他模型。</p>}
                <span className={styles.fieldLabel}>原单尺寸与清晰度</span>
                <p className={styles.small}>{originalOrder.ratio || "原比例待查询"}{originalOrder.width && originalOrder.height ? ` · ${originalOrder.width}×${originalOrder.height}` : ""}{originalOrder.resolution ? ` · ${originalOrder.resolution}` : ""}</p>
                <span className={styles.fieldLabel}>原单风格</span><p className={styles.small}>{originalOrder.styleName}</p>
                {originalOrder.assets.length > 0 && <><span className={styles.fieldLabel}>原单图片素材</span>
                  {originalOrder.assets.map((asset, index) => <p key={asset.assetId} className={styles.small}>@图{asset.imageNumber || index + 1} · {coverMaterialLabels[asset.role]}</p>)}</>}
              </div>
            </section>;
  const actionFooter = (
          <footer className={styles.actionFooter} data-testid="cover-fee-summary">
            {mainWorkspace && !originalOrder && settingsRow}
            <div className={styles.feeLine} aria-live="polite">
            {settingDetails}
            {pair ? <span className={styles.pairSummary}>4:3 + 3:4 · 各 1 张{!hasReview && pairTotal ? ` · 预计 ${pairTotal}` : ""}</span>
              : mainWorkspace && workbench.estimate && !workbench.originalLayout && <span data-testid="cover-image-fee">{workbench.feeText} / 张</span>}
            {typeof analysisPrice === "number" && analysisPrice > 0 && <p className={styles.analysisFee} data-testid="cover-analysis-fee">{originalOrder ? "原单分析已计费" : "分析费用"}：{analysisPrice} 积分</p>}
            {showPreparedUsagePricing && <p className={styles.analysisFee} data-testid="cover-analysis-fee-policy">{mainWorkspace ? "拆解按实际用量计费" : workbench.analysisFeeText}</p>}
            {mainWorkspace && !originalOrder && !workbench.error && !workbench.blockedReason && <>
              {workbench.estimateError ? <p className={styles.inlineError} role="alert">{workbench.estimateError} <button type="button" onClick={workbench.retryEstimate}>重新核价</button></p>
                : workbench.estimating ? <span>正在核对模型和费用</span>
                : workbench.freshBinding?.result.analysisBilling?.reusedFromOperationId && workbench.reviewReady ? <span>已沿用拆解 · 不重复计费</span>
                : (workbench.estimate || workbench.freshBinding?.result.quote)?.analysis?.amount === 0 && !hasReview ? <span>沿用已有拆解 · 免费</span> : null}
            </>}

            {workbench.blockedReason && !(mainWorkspace && workbench.waitingForBrief) && workbench.blockedReason !== analysisIssue?.message && (!originalOrder || workbench.uncertain) && <p className={styles.blockingReason} role="status">{workbench.blockedReason}</p>}
            {mainWorkspace && (workbench.error || workbench.notice && !workbench.reviewReady) && workbench.error !== analysisIssue?.message &&
              <p className={workbench.error ? styles.inlineError : styles.statusLine} role={workbench.error ? "alert" : "status"}>{workbench.error || workbench.notice}</p>}
            </div>
            {mainWorkspace && workbench.reviewReady && !workbench.uncertain ? <div className={styles.confirmSlot} ref={setReviewActionHost} /> : queryInsteadOfPreparing ? <button type="button" data-workbench-action="primary" className={styles.primary} disabled={processing} onClick={() => void workbench.recover(workbench.pending?.workflowVersion === 3)}>
              <RefreshCw size={17} />{processing ? "正在查询原任务…" : "查询原任务状态"}
            </button> : <button type="button" data-workbench-action="primary" className={styles.primary} disabled={Boolean(originalOrder) || processing || workbench.reviewReady || Boolean(workbench.blockedReason || workbench.estimateError || workbench.estimating)} onClick={() => {
              focusNextReview.current = true;
              void workbench.primaryAction(workbench.estimate);
            }}>
              {processing ? <Loader2 size={17} className={styles.spinning} /> : <Sparkles size={17} />}{originalOrder ? workbench.uncertain ? "原单待确认，仅可查询" : "原确认方案已保留" : buttonText}
            </button>}
            {workbench.pending && !queryInsteadOfPreparing && !(mainWorkspace && workbench.reviewReady && !workbench.uncertain) && (workbench.uncertain || !mainWorkspace && ["prepare", "review", "confirmation", "generation"].includes(workbench.pending.phase || "") || analysisIssue?.canRecoverFromReceipt) && <button type="button" data-workbench-action="secondary" className={styles.recover} disabled={processing} onClick={() => void workbench.recover()}><RefreshCw size={14} />查询原任务状态</button>}
            {workbench.recoverable && <button type="button" data-workbench-action="secondary" className={styles.recover} disabled={processing} onClick={() => void workbench.restorePrepared().then(() => setWorkspaceTab("plan"))}><RefreshCw size={14} />恢复原任务材料</button>}
          </footer>
  );

  return (
    <div data-cover-workbench="" data-main-cover-workbench={mainWorkspace || undefined} className={`secondary-workbench ${styles.root} ${mainWorkspace ? styles.studio : ""}`} onPaste={(event) => {
      if (event.clipboardData.files.length) { event.preventDefault(); if (canAddImages) void workbench.addFiles(event.clipboardData.files); }
    }}>
      {mainWorkspace ? <header className={styles.studioHeader}>
        <div className={styles.studioBrand}><span><Images size={19} strokeWidth={1.75} /></span><h1>封面工作台</h1></div>
        {workflow}
        <div className={styles.headerActions}>
          <UserThemeSwitcher />
          <button type="button" ref={historyTrigger} aria-expanded={historyOpen} disabled={processing || uploading}
            aria-controls={browsing ? "cover-library" : undefined} onClick={() => historyOpen ? closeLibrary() : showLibrary()}>
            <History size={16} />历史作品
          </button>
        </div>
      </header> : <SubPageHeader
        title="封面工作台"
        subtitle="先拆解内容，再生成封面。生成前可编辑方案。"
        icon={<ImagePlus className="h-5 w-5" />}
        rightSlot={<div className={styles.headerActions}>
          <UserThemeSwitcher />
          <button type="button" className="sub-page-nav-button flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap"
            data-variant="ghost" data-workbench-action="secondary" ref={historyTrigger} disabled={processing || uploading}
            aria-expanded={historyOpen} aria-controls={browsing ? "cover-library" : undefined}
            onClick={() => historyOpen ? closeLibrary() : showLibrary()}>
            <History className="sub-page-nav-icon shrink-0" /><span>历史作品</span>
          </button>
        </div>}
      />}

      {!mainWorkspace && <>{modeNavigation}{workflow}</>}
      <main className={styles.workspace} data-browsing={browsing || undefined} data-sheet={sheetVisible || undefined} data-type={visibleScenario}>
        {mainWorkspace && modeNavigation}
        <div className={mainWorkspace ? styles.production : styles.legacyContents} data-finished={mainWorkspace && savedCover || undefined}>
        <section className={`${styles.panel} ${styles.editor}`} aria-label="文案、图片与制作设置">
          <div className={styles.editorBody}>
            {originalOrder ? (mainWorkspace ? <p className={styles.originalReceipt}>原单材料已锁定，请先核对任务状态。</p> : orderSummary) : <>
            <div className={styles.briefBar}>
              <h2 className={styles.briefHeading}><label htmlFor="cover-workbench-text">{mainWorkspace && <FileText size={16} aria-hidden="true" />}{scenario.textLabel} {!mainWorkspace && !viewingSavedBrief && <span className={styles.required}>必填</span>}</label></h2>
              {mainWorkspace && !brief && !viewingSavedBrief && !workbench.pending && !workbench.uncertain && !workbench.freshBinding && <button className={styles.textButton} type="button" aria-label="查询最近一次拆解" title="查询最近一次拆解" disabled={inputsLocked} onClick={() => void workbench.findLastAnalysis()}><History size={15} /></button>}
              {!centerPaste && pasteControl}
              {mainWorkspace && <small className={styles.counter}>{brief.length.toLocaleString("zh-CN")} / 20,000 字</small>}
              {!historyPreview && workbench.hasPreviousDraft && !workbench.pending && !workbench.uncertain ? <button type="button" className={styles.textButton} disabled={processing} onClick={workbench.restorePreviousDraft}>恢复之前的草稿</button> : null}
            </div>
            <div className={mainWorkspace ? styles.manuscript : styles.legacyContents} data-empty={!brief && !viewingSavedBrief || undefined}>
              <textarea ref={briefInput} autoComplete="off" id="cover-workbench-text" className={styles.brief} value={brief}
                maxLength={20000} disabled={briefLocked} placeholder={mainWorkspace && animationStyle ? "输入或粘贴口播文案，提炼封面标题和画面构想…" : scenario.placeholder}
                onChange={(event) => { setPasteHint(""); workbench.setText(event.target.value); }} />
              {centerPaste && pasteControl}
              {pasteHint && pasteControl && <span className={styles.pasteHint} role="status">{pasteHint}</span>}
            </div>
            {viewingSavedBrief && briefLocked && <p className={styles.instructions}>当前草稿仍有待确认任务，请先恢复草稿查询。</p>}
            {!historyPreview && <>
            {!mainWorkspace && workbench.customComposition && <p className={styles.requirementsHint}>先填写商品或视频内容，再用图片编号说明制作要求；明确的文字要求优先于图片用途。
              <span>两张图片：@图{firstImageNumber} 是模特，@图{secondImageNumber} 是商品，让模特自然展示商品。</span>
              <span>三张图片：再用 @图{thirdImageNumber} 指定背景场景，或参考它的配色和标题布局；请说明要保留哪些外观、替换哪些内容。</span></p>}
            {!acceptsImages && workbench.inactiveImageCount > 0 && <div className={styles.noImages}><FileText size={15} /><p>{scenario.imagesHint}
              {workbench.inactiveImageCount > 0 && <span>{workbench.inactiveImageCount} 张图片已保留在草稿中，本次口播生成不会使用。切换回其他方式可继续使用。</span>}</p></div>}
            {acceptsImages && <>
            <div className={styles.materialHeading}><strong>{scenario.imagesLabel} <span>{workbench.scenario === "product" ? "选填" : "必填"}</span></strong><span>{workbench.materials.length} / 3 张</span></div>
            {!mainWorkspace && <p className={styles.materialHint}>{scenario.imagesHint}</p>}
            {showImageMode && <div className={styles.imageModes} role="group" aria-label="商品图片处理方式">
              <button type="button" data-workbench-control="choice" aria-label="智能合成" aria-pressed={workbench.imageMode === "compose"} disabled={inputsLocked} onClick={() => workbench.setImageMode("compose")}>
                <Sparkles size={15} /><span><strong>智能合成</strong><small>参考外观，重新构图</small></span>
              </button>
              <button type="button" data-workbench-control="choice" aria-label="保留原图" aria-pressed={workbench.imageMode === "preserve"} disabled={inputsLocked} onClick={() => workbench.setImageMode("preserve")}>
                <ImagePlus size={15} /><span><strong>保留原图</strong><small>保留整图，自动加字</small></span>
              </button>
            </div>}
            <input ref={upload} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden disabled={!canAddImages} onChange={(event) => {
              if (event.target.files) void workbench.addFiles(event.target.files);
              event.target.value = "";
            }} />
            <div className={`${styles.drop} ${dragging ? styles.dragging : ""}`} role="button" tabIndex={canAddImages ? 0 : -1} aria-disabled={!canAddImages}
              aria-label="添加封面图片，支持选择、拖入或粘贴" onClick={() => { if (canAddImages) upload.current?.click(); }}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (canAddImages) upload.current?.click(); } }}
              onDragOver={(event) => { event.preventDefault(); if (canAddImages) setDragging(true); }} onDragLeave={() => setDragging(false)}
              onDrop={(event) => { event.preventDefault(); setDragging(false); if (canAddImages) void workbench.addFiles(event.dataTransfer.files); }}>
              <span className={styles.dropIcon}><ImagePlus size={23} /></span>
              <div><strong>{workbench.materials.length >= 3 ? "已添加 3 张图片" : workbench.materials.length ? "继续添加图片"
                : visibleScenario === "product" ? "添加商品实拍图（选填）" : visibleScenario === "background" ? "上传要加字的原图" : "添加参考图（1–3 张）"}</strong>
                <span>点击、拖入或粘贴 · PNG、JPEG、WebP · 单张 ≤ 5 MB</span></div>
            </div>
            {workbench.materials.length > 0 && <div className={styles.materialList}>
              {workbench.materials.map((asset) => {
                const reviewedUsage = reviewedComposition ? coverReviewedMaterialUsage(asset, workbench.reviewDraft) : undefined;
                return <div className={styles.material} key={asset.id} data-image-number={asset.imageNumber}>
                {/* Account-owned local blob URLs only; remote assets are read with authentication. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={asset.previewUrl} alt={asset.name} className={styles.materialImage} />
                <div className={styles.materialMeta}><strong title={asset.name}>{workbench.customComposition && <span className={styles.imageNumber}>@图{asset.imageNumber}</span>}{asset.name}</strong>
                  {workbench.customComposition ? reviewedUsage ? <>
                    <span className={styles.materialRole} aria-label={`@图${asset.imageNumber}方案用途`}>方案用途：{COVER_REVIEW_MATERIAL_ROLE_LABELS[reviewedUsage.role]}</span>
                    <button type="button" className={styles.textButton} disabled={inputsLocked}
                      aria-label={`编辑@图${asset.imageNumber}方案用途`} aria-controls={coverReviewMaterialRoleEditorId(reviewedUsage.assetId, reviewedUsage.imageNumber)}
                      onClick={() => focusMaterialRole(reviewedUsage.assetId, reviewedUsage.imageNumber)}>在方案中调整用途</button>
                  </> : <select aria-label={`${asset.name}的图片用途`} value={asset.role} disabled={inputsLocked || reviewedComposition}
                    onChange={(event) => workbench.changeRole(asset.id, event.target.value as CoverMaterialRole)}>
                    {Object.entries(COVER_REVIEW_MATERIAL_ROLE_LABELS).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
                  </select> : <span className={styles.materialRole} aria-label={`${asset.name}的图片用途`}>{asset.role === "identity_subject" ? "商品照片 · 保留整张原图" : asset.role === "background_canvas" ? "背景图 · 保留整张原图" : "参考封面 · 参考配色与布局"}</span>}
                  <span className={asset.status === "failed" ? styles.inlineError : styles.small} role="status">
                    {asset.status === "uploading" ? "正在上传…" : asset.status === "failed" ? asset.error : asset.width && asset.height ? `${asset.width} × ${asset.height}` : "图片已就绪"}
                  </span>
                </div>
                <button type="button" className={styles.iconButton} disabled={inputsLocked} aria-label={`移除图片${asset.name}`} onClick={() => workbench.removeMaterial(asset.id)}><X size={14} /></button>
              </div>; })}
            </div>}
            </>}
            {!mainWorkspace && !viewingSavedBrief && <p className={styles.instructions}>{processingNote}</p>}
            </>}
            {!mainWorkspace && generationSettings}
            </>}
          </div>
          {!mainWorkspace && actionFooter}
        {mainWorkspace && (viewingSavedBrief ? <footer className={styles.actionFooter}>
          <div className={styles.feeLine} aria-live="polite">
            {workbench.error ? <span role="alert" className={styles.inlineError}>{workbench.error}</span> :
              <span>{workbench.pairedRatio && !workbench.pending ? "沿用原文，核价后再生成。原图保留。" : historyPreview ? "直接修改上方文案即可新建草稿，原作品会保留" : "封面已保存"}</span>}
          </div>
          <div className={styles.versionActions}>
          <button type="button" disabled={historyPreview ? processing : briefLocked} className={workbench.pairedRatio && !workbench.pending ? styles.backToDraft : styles.primary} onClick={() => {
            if (historyPreview) workbench.newDraft();
            else { workbench.setText(""); setWorkspaceTab("plan"); }
            requestAnimationFrame(() => document.getElementById("cover-workbench-text")?.focus());
          }}>{historyPreview ? (workbench.text.trim() || workbench.materials.length ? "继续编辑草稿" : "返回创作") : "新建封面"}</button>
          {workbench.pairedRatio && !workbench.pending && <button type="button" className={styles.primary}
            disabled={briefLocked || workbench.modelsState !== "ready" || workbench.stylesLoading}
            onClick={() => { focusNextReview.current = true; void workbench.prepareOtherOrientation(); }}>
            {workbench.busy === "preparing" ? "正在核价…" : `做${["4:3", "16:9"].includes(workbench.pairedRatio) ? "横" : "竖"}版 · ${workbench.pairedRatio}`}
          </button>}
          </div>
        </footer> : actionFooter)}

        </section>

        {mainWorkspace && !sheetVisible && <CoverPlanOutline mode={visibleScenario} preserve={workbench.originalLayout} />}
        {sheetVisible && <div ref={editorBody} className={styles.planSheet}>
          {orderSummary}
          {historyPreview ? <>
            <div className={styles.reviewBar}><h2 className={styles.reviewHeading} ref={reviewAnchor} tabIndex={-1}><Sparkles size={16} aria-hidden="true" />拆解方案</h2></div>
            <CoverHistoryReview key={historyPreview.assetId} token={identity.token} assetId={historyPreview.assetId!} historyRecordId={historyPreview.historyRecordId!} />
          </> : reviewSection}
          {suggestion}
        </div>}
        <section className={`${styles.panel} ${styles.previewPanel}`} aria-label="封面预览与标题编辑">
          {mainWorkspace && <div className={styles.proofBar}>
            <div className={styles.proofTitle}>
              <h2 ref={previewHeading} tabIndex={-1}>{previewLabel}</h2>
              <span>{pair && !savedCover ? "横竖双版 · 4:3 + 3:4" : <>{previewOutput.width > previewOutput.height ? "横版" : "竖版"} · {previewOutput.width} × {previewOutput.height}</>}</span>
            </div>
            {savedCover ? <div className={styles.fileActions}>
              {imageUrl && sizeToggle}
              {historyPreview?.renderPlan?.planVersion === 2 && !workbench.nativeSelected && <button type="button" disabled={briefLocked} onClick={() => workbench.editLayout(historyPreview)}>调整排版</button>}
              {!zoomItem && downloadSelected}
            </div> : waitingForCover && <button type="button" onClick={() => setZoomItem(example)}><Images size={15}/>查看成品示例</button>}
          </div>}
          {mainWorkspace ? showingExample && <div className={styles.inspectorBar}>
            <span className={styles.exampleLabel}>{exampleMode} · 风格示例</span>
          </div> : <div className={styles.previewTop}><div><div className={styles.workspaceTabs}>
            <button type="button" id="cover-plan-tab" data-workbench-control="choice" aria-pressed={workspaceTab === "plan"} onClick={() => setWorkspaceTab("plan")}>拆解方案</button>
            <button type="button" data-workbench-control="choice" aria-pressed={workspaceTab === "result"} onClick={() => setWorkspaceTab("result")}>封面成品</button>
          </div>{imageUrl && <p aria-live="polite">{workbench.processText}</p>}</div>
            {!mainWorkspace && workspaceTab === "result" && <div className={styles.viewTabs}><button type="button" data-workbench-control="choice" aria-pressed={!thumbnail} onClick={() => setThumbnail(false)}>大图</button><button type="button" data-workbench-control="choice" aria-pressed={thumbnail} onClick={() => setThumbnail(true)}>缩略图</button></div>}
          </div>}
          {workbench.exportStatus && <div className={styles.exportStatus} role={workbench.exportStatus.error ? "alert" : "status"}>
            <span>{workbench.exportStatus.message}</span>
            {!processing && <button type="button" aria-label="关闭保存提示" onClick={workbench.dismissExportStatus}><X size={14} /></button>}
          </div>}
          {!mainWorkspace && workspaceTab === "plan" && reviewSection}
          <div ref={stage} className={styles.stage} data-view={workspaceTab} data-saved={savedCover || undefined} style={!mainWorkspace && workspaceTab === "plan" && (workbench.reviewDraft || analysisIssue) ? { display: "none" } : undefined} aria-busy={workbench.previewBusy}>
            {imageUrl ? <div className={styles.canvas} style={{ width: canvasWidth, aspectRatio: `${previewOutput.width}/${previewOutput.height}` }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl} alt={workbench.selected ? `封面：${workbench.selected.title}` : "已添加的封面图片"} className={styles.coverImage}
                style={{ objectFit: mainWorkspace || workbench.nativeSelected || showEditableBackground && workbench.originalLayout ? "contain" : "cover" }} />
              {mainWorkspace && <button type="button" className={styles.zoomTrigger} aria-label="放大当前封面"
                onClick={() => setZoomItem({ src: imageUrl, title: previewTitle, assetId: workbench.selected?.assetId, createdAt: workbench.selected?.createdAt, ratio: workbench.selected?.ratio || workbench.ratio })}><ZoomIn size={17} /></button>}
            </div> : showingExample ? (
              <CoverEdition key={visibleScenario + (animationStyle ? workbench.styleKey : "")} mode={visibleScenario}
                contrast={animationStyle && workbench.styleKey === "funny-cartoon"} ratio={workbench.ratio} />
            ) : showingDraft ? (
              <div className={styles.draftStage} role="status">
                <div className={styles.draftFrames} aria-hidden="true">{(pair ? ["4:3", "3:4"] as const : [workbench.ratio]).map(r =>
                  <span key={r} style={{ aspectRatio: r.replace(":", "/") }}><Images size={25} strokeWidth={1.4} /></span>)}</div>
                <strong>{workbench.reviewReady ? "方案已就绪，等待生成" : workbench.originalLayout ? "等待添加原图" : "尚未生成封面"}</strong>
                <p>{draftHint}</p>
              </div>
            ) : <div className={styles.emptyPreview} role="status">
              {processing ? <Loader2 size={30} className={styles.spinning} aria-hidden="true" /> : <ImagePlus size={32} aria-hidden="true" />}
              <p>{mainWorkspace && !processing && !workbench.uncertain && !workbench.selected
                ? workbench.previewError || analysisIssue?.message || workbench.error || emptyPreviewMessage : emptyPreviewMessage}</p>
            </div>}
            {(workbench.previewBusy || workbench.renderedPreviewError) && <p className={`${styles.previewHint} ${workbench.renderedPreviewError ? styles.inlineError : ""}`} role="status">
              {workbench.previewBusy ? <><Loader2 size={13} className={styles.spinning} />预览更新中…</> : workbench.renderedPreviewError}
            </p>}
          </div>
          {mainWorkspace && imageUrl && (processing || workbench.uncertain || workbench.previewError || workbench.selected && !savedCover) &&
            <p role="status" className={styles.previewStatus}>{emptyPreviewMessage}</p>}
          {(mainWorkspace || workspaceTab === "result") && (savedCover || manualLayoutAvailable) && <div className={styles.previewBottom}>
            {mainWorkspace && savedCover && workbench.selected && <CoverDetails key={workbench.selected.id} task={workbench.selected} dirty={workbench.dirty} pending={previewUnconfirmed} />}
            {!mainWorkspace && savedCover && <div className={styles.resultActions}>
              <div><strong>{workbench.dirty ? "封面已有新修改" : "封面已完成"}</strong>
                <span>{previewUnconfirmed ? "当前修改正在更新预览" : workbench.dirty ? "下载时自动保存当前修改" : workbench.selected?.outputWidth ? `${workbench.selected.outputWidth}×${workbench.selected.outputHeight} · 已保存` : "已保存，可直接下载"}</span>
              </div>
              <div><button type="button" data-workbench-action="secondary" disabled={processing} onClick={() => { workbench.newDraft(); if (mainWorkspace) setWorkspaceTab("plan"); }}>{historyPreview ? "返回工作台" : "制作下一张"}</button>
                <button type="button" data-workbench-action="primary" className={styles.download} disabled={!canDownload || processing || workbench.uncertain || previewUnconfirmed} onClick={() => void workbench.saveOrDownload(true)}>
                  <Download size={16} />{workbench.dirty ? "保存并下载" : "下载封面"}
                </button></div>
            </div>}
            {canEdit ? <OptionalEditor key={workbench.selected?.id || workbench.originalMaterial?.assetId} className={styles.optionalEditor}>
              <OptionalEditorHeading>{savedCover ? "调整标题和排版" : "标题和排版"}</OptionalEditorHeading>
              <div className={styles.editingBody}>
                <p className={styles.editingHelp}>{savedCover ? "成品可直接下载；只有需要修改时才调整这里。改字不会重新生成画面。" : "默认将自动提炼标题。也可以在这里指定标题，手动完成原图排版。"}</p>
                <div className={styles.titleHeader}><label htmlFor="cover-workbench-title">封面标题</label><span>可编辑，按回车换行</span></div>
                <textarea autoComplete="off" id="cover-workbench-title" className={styles.titleInput} rows={2} maxLength={80} value={workbench.title}
                  disabled={processing} placeholder="填写希望使用的标题" onChange={(event) => workbench.changeTitle(event.target.value)} />
                {workbench.canApplyAutomaticLayout && !workbench.generatedOverlayLayout && <button type="button" disabled={processing || workbench.uncertain} onClick={workbench.applyAutomaticLayout}>自动留白排版</button>}
                {workbench.generatedOverlayLayout ? <p className={styles.editingHelp}>自动留白排版：一至两行标题位于独立顶栏，字号自动适配；整张图片完整放在下方，文字与图片分开。保存后保留原作品。</p> : <div className={styles.titleControls}>
                  <label>左右位置 <span>{Math.round(workbench.titleStyle.x * 100)}%</span><input type="range" min="2" max="70" disabled={processing} value={Math.round(workbench.titleStyle.x * 100)}
                    onChange={(event) => workbench.changeTitleStyle({ x: Number(event.target.value) / 100 })} /></label>
                  <label>上下位置 <span>{Math.round(workbench.titleStyle.y * 100)}%</span><input type="range" min="2" max="50" disabled={processing} value={Math.round(workbench.titleStyle.y * 100)}
                    onChange={(event) => workbench.changeTitleStyle({ y: Number(event.target.value) / 100 })} /></label>
                  <label>字号大小 <span>{Math.round(workbench.titleStyle.scale * 100)}%</span><input type="range" min="70" max="130" disabled={processing} value={Math.round(workbench.titleStyle.scale * 100)}
                    onChange={(event) => workbench.changeTitleStyle({ scale: Number(event.target.value) / 100 })} /></label>
                  <label className={styles.colorControl}>标题颜色<input type="color" disabled={processing} value={workbench.titleStyle.color} onChange={(event) => workbench.changeTitleStyle({ color: event.target.value.toUpperCase() })} /></label>
                </div>}
                <div className={styles.toolbar}><span className={styles.versionNote}>{previewUnconfirmed ? "请等待当前排版预览完成后保存或下载" : "另存为时会同步保存当前排版。"}</span>
                  <div><button type="button" data-workbench-action="secondary" disabled={!canSave || processing || workbench.uncertain || previewUnconfirmed} onClick={() => void workbench.saveOrDownload(false)}><Save size={15} />保存排版</button>
                    {!savedCover && !(browsing && selecting) && <button type="button" data-workbench-action="primary" className={styles.download} disabled={!canDownload || processing || workbench.uncertain || previewUnconfirmed} onClick={() => void workbench.saveOrDownload(true)}><Download size={15} />排版并另存为…</button>}</div>
                </div>
              </div>
            </OptionalEditor> : !mainWorkspace && savedCover && <p className={styles.legacyResultNote}>{workbench.nativeSelected
              ? "请核对文字和裁切。标题已融入图片，改字需重新生成并确认费用。"
              : "此历史版本可直接下载；完整编辑需要原始图层。"}</p>}
          </div>}
        </section>
        {browsing && <dialog className={styles.historyDrawer} ref={drawer} aria-label={exampleMode + "历史作品"}
          onCancel={event => { event.preventDefault(); if (selecting) setSelecting(false); else closeLibrary(); }}
          onClick={event => { if (event.target === event.currentTarget && event.clientX < event.currentTarget.getBoundingClientRect().left) closeLibrary(); }}>
          <div className={styles.historyHeading}><strong>创作历史 <span>{exampleMode}</span></strong><button type="button" aria-label="收起历史作品" onClick={closeLibrary}><X size={18} /></button></div>
          <CoverHistoryLibrary key={visibleScenario} modeLabel={exampleMode} tasks={savedResults} current={workbench.selected?.assetId} disabled={processing || uploading}
          onOpen={openSaved} selecting={selecting} setSelecting={setSelecting} onSave={items => workbench.saveOrDownload(true, items)}
          loading={workbench.historyBusy} error={workbench.historyError} hasNext={Boolean(workbench.historyNext)}
          refresh={() => void workbench.refreshHistory()} more={() => void workbench.refreshHistory(workbench.historyNext!)}>
          {modeResults.filter(task => !isSavedCoverTask(task)).map((task) => <button type="button" key={task.id} className={styles.historyCard}
            data-cover-asset-id={task.assetId} data-cover-history-id={task.historyRecordId} disabled={processing} onClick={() => openSaved(task)}>
            <span className={styles.historyIcon}><ImagePlus size={24} /></span><span><strong>{task.title || "未命名封面"}</strong><small>{task.ratio} · {task.modelName || "封面作品"}</small>
              <small>{new Date(task.createdAt).toLocaleString("zh-CN", { hour12: false })}</small></span>
            <em>{isSavedCoverTask(task) ? task.status === "display_pending" ? "预览待载入" : "已保存" : task.status === "done" || task.status === "display_pending" ? "交付待确认" : task.status === "unknown" ? "待确认" : task.status === "running" ? "处理中" : task.status === "cancelled" ? "已停止" : "未完成"}</em>
          </button>)}
        </CoverHistoryLibrary></dialog>}
        </div>
        {mainWorkspace && <CoverRecentRail key={visibleScenario} tasks={savedResults} current={workbench.selected?.assetId}
          disabled={processing || uploading} loading={workbench.historyBusy} error={workbench.historyError}
          selecting={railSelecting} setSelecting={setRailSelecting} onSave={items => workbench.saveOrDownload(true, items)}
          onOpen={openSaved} onExpand={showLibrary} />}
      </main>
      {!mainWorkspace && !historyPreview && (workbench.error || workbench.notice) && (workspaceTab !== "plan" || workbench.error !== analysisIssue?.message) && <div className={`${styles.feedback} ${workbench.error ? styles.errorFeedback : ""}`} role={workbench.error ? "alert" : "status"}>{workbench.error || workbench.notice}</div>}

      {zoomItem && <CoverZoomPreview item={zoomItem} onClose={() => setZoomItem(null)}
        action={zoomItem.assetId && zoomItem.assetId === workbench.selected?.assetId && zoomItem.src === imageUrl ? downloadSelected : null}
        status={workbench.exportStatus?.message} />}
      {workbench.savePrompt && <CoverDownloadFallback {...workbench.savePrompt} />}
      {!mainWorkspace && workbench.historyOpen && <div className={styles.historyBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) workbench.setHistoryOpen(false); }}>
        <section ref={historyPanel} className={styles.historyPanel} role="dialog" aria-modal="true" aria-labelledby="cover-workbench-history-heading">
          <header><div><h2 id="cover-workbench-history-heading">历史作品</h2><p>打开保存版本或查询仍在处理的任务</p></div><button type="button" autoFocus aria-label="关闭历史作品" onClick={() => { workbench.setHistoryOpen(false); historyTrigger.current?.focus(); }}><X size={18} /></button></header>
          <div className={styles.historyBody}>
            {workbench.historyBusy && <p className={styles.historyNotice}><Loader2 size={16} className={styles.spinning} />正在读取历史作品…</p>}
            {workbench.historyError && <p className={styles.inlineError}>{workbench.historyError}</p>}
            {!workbench.historyBusy && !workbench.results.length && <p className={styles.historyNotice}>还没有封面作品，制作完成后会显示在这里。</p>}
            {workbench.results.map((task) => <button type="button" key={task.id} className={styles.historyCard}
              data-cover-asset-id={task.assetId} data-cover-history-id={task.historyRecordId} onClick={() => workbench.openHistory(task)}>
              <span className={styles.historyIcon}><ImagePlus size={24} /></span><span><strong>{task.title || "未命名封面"}</strong><small>{task.ratio} · {task.modelName || "封面作品"}</small>
                <small>{new Date(task.createdAt).toLocaleString("zh-CN", { hour12: false })}</small></span>
              <em>{isSavedCoverTask(task) ? task.status === "display_pending" ? "预览待载入" : "已保存" : task.status === "done" || task.status === "display_pending" ? "交付待确认" : task.status === "unknown" ? "待确认" : task.status === "running" ? "处理中" : task.status === "cancelled" ? "已停止" : "未完成"}</em>
            </button>)}
          </div>
          <footer><button type="button" disabled={workbench.historyBusy} onClick={() => void workbench.refreshHistory()}><RefreshCw size={14} />刷新历史</button>
            {workbench.historyNext && <button type="button" disabled={workbench.historyBusy} onClick={() => void workbench.refreshHistory(workbench.historyNext!)}>加载更多</button>}</footer>
        </section>
      </div>}
    </div>
  );
}
