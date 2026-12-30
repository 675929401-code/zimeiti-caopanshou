"use client";

import { notifyWorkspaceUpdate, observeWorkspaceUpdates } from "@/lib/workspace-updates";
import { CommerceModelTools } from "./commerce-admin-navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  GripVertical,
  PackageSearch,
  Pin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import layoutStyles from "@/app/admin/admin-layout.module.css";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { WorkspaceConfigurationOverview } from "./WorkspaceConfigurationOverview";
import { ProviderConcurrencyDialog } from "./ProviderConcurrencyDialog";
import { WorkspaceToolboxStatus } from "./WorkspaceToolboxStatus";
import styles from "./workspace-configuration.module.css";
import storyboardStyles from "./storyboard-configuration.module.css";
import { StoryboardConfigurationHeader } from "./StoryboardConfigurationHeader";
import { WorkspaceCatalogReadback } from "./WorkspaceCatalogReadback";
import { compareWorkspaceDirectory, workspaceCatalogReadbackSource, type WorkspaceCatalogReadbackModel, type WorkspacePublication } from "@/lib/workspace-catalog-readback";
import { MarketplaceNavigationAdminPanel } from "./marketplace-navigation-admin-panel";
import { ModelBadge } from "@/components/model-badge";
import { isVideoCatalogDisplaySurface } from "@/lib/video-workspace-catalog";
import { publicVideoModelCompatibilityMessage } from "@/lib/video-model-public-status";
import type { WorkspaceModelKind, WorkspaceModelSurface } from "@/lib/workspace-model-policy";
import {
  WORKSPACE_PROJECT_NAVIGATION,
  type WorkspaceEmbeddedTab,
  type WorkspaceProjectId,
  type WorkspaceSpecializedTarget,
} from "@/lib/workspace-project-navigation";

type ModelKind = WorkspaceModelKind;
type SurfaceId = WorkspaceModelSurface;

type ModelIssue = { code: string; message: string };
type WorkspaceModel = {
  id: string;
  publicId: string;
  name: string;
  modelName: string;
  icon_url?: string | null;
  kind: ModelKind;
  assigned: boolean;
  compatible: boolean;
  publishable: boolean;
  catalogDisplayable: boolean;
  visibleNow: boolean;
  active: boolean;
  hidden: boolean;
  priceReady: boolean;
  activationReady: boolean;
  availabilityMessage: string;
  compatibilityCode?: string;
  capabilitiesVerified?: boolean;
  capabilityLabels: string[];
  issues: ModelIssue[];
  warnings: ModelIssue[];
  order: number | null;
  fallbackOrder: number;
  provider: string;
  providerUrl: string;
  providerHost: string;
  channelLabel: string;
  priceLabels: string[];
  costLabels: string[];
};

type WorkspaceSurface = {
  id: SurfaceId;
  kind: ModelKind;
  label: string;
  description: string;
  models: WorkspaceModel[];
};

type Catalog = { surfaces: WorkspaceSurface[]; publication?: WorkspacePublication; access: { mode: "read" | "manage" } };
type WorkspaceEdit =
  | { action: "assign"; surface: SurfaceId; kind: ModelKind; modelId: string; enabled: boolean }
  | { action: "reorder"; surface: SurfaceId; kind: ModelKind; modelIds: string[] };

function editMatchesCatalog(edit: WorkspaceEdit, catalog: Catalog) {
  if (catalog.access?.mode !== "manage") return false;
  const surface = catalog.surfaces.find((item) => item.id === edit.surface);
  if (!surface) return false;
  const ids = surface.models.filter((model) => model.assigned).map((model) => model.id);
  if (edit.action === "assign") return ids.includes(edit.modelId) === edit.enabled;
  return ids.length === edit.modelIds.length && ids.every((id, index) => id === edit.modelIds[index]);
}

type OrderSaveState = "idle" | "dirty" | "saving" | "saved" | "failed";

const SPECIALIZED_COPY: Record<WorkspaceSpecializedTarget, { title: string; body: string }> = {
  "digital-human": { title: "数字人能力配置", body: "照片说话、视频换口型、音频和源视频要求在这里按能力校验，普通视频模型不会混入。" },
  "voice-studio": { title: "智音工坊", body: "管理会员可选音色和试听状态。" },
  commerce: { title: "带货 Agent 配置", body: "每项操作独立绑定主模型、候补模型和能力要求，避免全局模型覆盖业务策略。" },
  "manju-workbench": { title: "漫剧工作台配置", body: "集中查看漫剧生产能力、依赖模型与语音配置。" },
  plugins: { title: "内容工具箱配置", body: "视频提取、格式处理和第三方能力按插件协议及输入合同管理。" },
};

const SURFACE_TAB_LABELS: Partial<Record<SurfaceId, string>> = {
  "storyboard-image": "生图",
  "storyboard-video": "生视频",
  "film-studio-image": "生图",
  "film-studio-video": "生视频",
  "publish-center-image": "生图",
  "publish-center-video": "生视频",
  "commerce-generation-video": "普通视频生成",
  "commerce-video": "爆款视频复刻",
};

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "操作失败";
}

async function responseJson<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "请求失败");
  return data;
}

function clampIndex(value: number, length: number) {
  return Math.max(0, Math.min(length - 1, value));
}

function toReadOnlyCatalog(catalog: Catalog): Catalog {
  return {
    access: { mode: "read" },
    publication: catalog.publication,
    surfaces: catalog.surfaces.map((surface) => ({
      ...surface,
      models: surface.models.map((model) => ({
        ...model,
        modelName: "",
        provider: "",
        providerUrl: "",
        providerHost: "",
        channelLabel: "",
        costLabels: [],
        issues: [],
        warnings: [],
        availabilityMessage: model.publishable ? model.availabilityMessage
          : publicVideoModelCompatibilityMessage(model.compatibilityCode) || "当前模型暂不可提交",
      })),
    })),
  };
}

export function WorkspaceModelsAdminTab({
  token,
  selectedProject = "storyboard",
  visibleProjectIds,
  canManage = false,
  hasModelWritePermission = false,
  onUnlock,
  publishingSettings,
  nativePublishingSettings,
  nativePublishingDirty = false,
  videoAppearance,
  toolboxRefreshKey = "",
  toolboxUnlocked = false,
  onNavigationDirtyChange,
  onModelOrderDirtyChange,
  onProjectChange,
  renderAdminTarget,
  renderEmbeddedTab,
  renderCommerceAdmin,
  commerceAdminLocked = false,
}: {
  token: string;
  selectedProject?: WorkspaceProjectId;
  visibleProjectIds?: readonly WorkspaceProjectId[];
  canManage?: boolean;
  hasModelWritePermission?: boolean;
  onUnlock?: () => void;
  publishingSettings?: ReactNode;
  nativePublishingSettings?: ReactNode;
  nativePublishingDirty?: boolean;
  videoAppearance?: ReactNode;
  toolboxRefreshKey?: string;
  toolboxUnlocked?: boolean;
  onNavigationDirtyChange?: (dirty: boolean) => void;
  onModelOrderDirtyChange?: (dirty: boolean) => void;
  onProjectChange?: (project: WorkspaceProjectId) => void;
  renderAdminTarget?: (target: WorkspaceSpecializedTarget) => ReactNode;
  renderEmbeddedTab?: (tab: WorkspaceEmbeddedTab) => ReactNode;
  renderCommerceAdmin?: () => ReactNode;
  commerceAdminLocked?: boolean;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const catalogRead = useRef(0);
  const [loading, setLoading] = useState(true);
  const saving = useRef(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<WorkspaceEdit | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedView, setSelectedView] = useState<{ project: WorkspaceProjectId; view: string } | null>(null);
  const [draggedModelId, setDraggedModelId] = useState("");
  const [dragOver, setDragOver] = useState<{ id: string; position: "before" | "after" } | null>(null);
  const orderBases = useRef<Partial<Record<SurfaceId, string>>>({});
  const [draftOrders, setDraftOrders] = useState<Partial<Record<SurfaceId, string[]>>>({});
  const [orderSaveStates, setOrderSaveStates] = useState<Partial<Record<SurfaceId, OrderSaveState>>>({});
  useEffect(() => {
    if (!notice && !error) return;
    const timer = window.setTimeout(() => {
      setNotice("");
      setError("");
    }, error ? 5500 : 2400);
    return () => window.clearTimeout(timer);
  }, [notice, error]);

  const visibleNavItems = useMemo(() => {
    if (!visibleProjectIds) return WORKSPACE_PROJECT_NAVIGATION;
    const allowedProjects = new Set<WorkspaceProjectId>(visibleProjectIds);
    return WORKSPACE_PROJECT_NAVIGATION.filter((item) => allowedProjects.has(item.id));
  }, [visibleProjectIds]);
  const activeNav = visibleNavItems.find((item) => item.id === selectedProject) || visibleNavItems[0] || null;
  const isStoryboard = activeNav?.id === "storyboard";
  const isPublishing = activeNav?.id === "publish-center";
  const isMarketplaceNavigation = activeNav?.id === "marketplace-navigation";
  const [showPublishingModels, setShowPublishingModels] = useState(false);
  const [showNativePublishing, setShowNativePublishing] = useState(false);
  const surfaceTabs = (activeNav?.surfaceIds || []).map((id) => ({
    id,
    label: SURFACE_TAB_LABELS[id] || catalog?.surfaces.find((surface) => surface.id === id)?.label.split(" · ").pop() || id,
  }));
  const commerceProject=activeNav?.id==='commerce';
  useEffect(()=>{
    if(!commerceProject)return;
    const syncView=()=>{
      const panel=new URLSearchParams(window.location.search).get('commerceModels');
      setSelectedView({project:'commerce',view:panel&&activeNav.surfaceIds?.some(id=>id===panel)?panel:'commerce-admin'});
    };
    syncView();
    window.addEventListener('popstate',syncView);
    return ()=>window.removeEventListener('popstate',syncView);
  },[commerceProject,activeNav?.surfaceIds]);
  function goCommerceView(view:string){
    const url=new URL(window.location.href);
    if(view==='commerce-admin'){
      url.searchParams.delete('commerceModels');
      url.searchParams.set('commercePanel','cards');
      for(const key of ['fieldKey','cardKey','cardSection'])url.searchParams.delete(key);
    }else url.searchParams.set('commerceModels',view);
    window.history.pushState({},'',url);
    setSelectedView({project:'commerce',view});
  }
  const activeView = selectedView?.project === activeNav?.id ? selectedView?.view : undefined;
  const effectiveView = activeView ?? (activeNav?.id === "commerce" ? "commerce-admin" : surfaceTabs[0]?.id);
  const commerceAdminView = effectiveView === "commerce-admin";
  const commercePanel=commerceAdminView?renderCommerceAdmin?.():null;
  const surfaceId = surfaceTabs.find((tab) => tab.id === effectiveView)?.id ?? "storyboard-image";
  const showModelDirectory = surfaceTabs.length > 0 && !commerceAdminView && (!isPublishing || showPublishingModels);
  const workspaceHref = activeNav?.memberHref ?? (surfaceTabs.length ? workspaceCatalogReadbackSource(surfaceId)?.href : undefined);
  const scopedDesign = activeNav && activeNav.id !== "manju" && activeNav.id !== "image" && activeNav.id !== "digital-human";
  const orderDraftPending = Object.keys(draftOrders).length > 0;

  useEffect(() => {
    if (activeNav && activeNav.id !== selectedProject) onProjectChange?.(activeNav.id);
  }, [activeNav, onProjectChange, selectedProject]);

  useEffect(() => { onModelOrderDirtyChange?.(orderDraftPending); }, [onModelOrderDirtyChange, orderDraftPending]);
  useEffect(() => () => onModelOrderDirtyChange?.(false), [onModelOrderDirtyChange]);

  const load = useCallback(async (silent = false, background?: AbortSignal) => {
    const read = ++catalogRead.current;
    if (!silent) setLoading(true);
    setError("");
    try {
      const timeout = AbortSignal.timeout(15_000);
      const response = await fetch("/api/admin/workspace-models", {
        signal: background ? AbortSignal.any([background, timeout]) : timeout,
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const nextCatalog = await responseJson<Catalog>(response);
      if (read !== catalogRead.current || background?.aborted) return;
      if (!Array.isArray(nextCatalog.surfaces)) throw new Error("模型列表暂时无法读取，请重试。");
      const visibleCatalog = canManage ? nextCatalog : toReadOnlyCatalog(nextCatalog);
      setCatalog(visibleCatalog);
      return visibleCatalog;
    } catch (cause) {
      if (read === catalogRead.current && !background?.aborted) setError(messageOf(cause));
    } finally {
      if (read === catalogRead.current) setLoading(false);
    }
  }, [canManage, token]);

  useEffect(() => {
    if (!canManage) {
      setPickerOpen(false);
      setCatalog(current => current && toReadOnlyCatalog(current));
    }
    if (showModelDirectory) void load();
    return () => { catalogRead.current += 1; };
  }, [canManage, showModelDirectory, load]);

  useEffect(() => {
    if (!isPublishing) {
      setShowPublishingModels(false);
      setShowNativePublishing(false);
    }
  }, [isPublishing]);

  useEffect(() => {
    setPickerOpen(false);
    setPickerQuery("");
    setQuery("");
  }, [activeNav, effectiveView]);

  const currentSurface = showModelDirectory ? catalog?.surfaces.find((surface) => surface.id === surfaceId) ?? null : null;
  const removingId = pending?.action === "assign" && pending.surface === surfaceId && !pending.enabled
    ? pending.modelId : null;
  const draft = draftOrders[surfaceId];
  const assignedModels = useMemo(() => {
    const assigned = currentSurface?.models.filter((model) => model.assigned && model.id !== removingId) || [];
    if (!draft?.length) return assigned;
    const byId = new Map(assigned.map((model) => [model.id, model]));
    return [
      ...draft.map((id) => byId.get(id)).filter((model): model is WorkspaceModel => Boolean(model)),
      ...assigned.filter((model) => !draft.includes(model.id)),
    ];
  }, [currentSurface, draft, removingId]);
  const currentOrderSaveState = orderSaveStates[surfaceId] || "idle";
  const mutating = pending !== null;
  // Do not rebase a draft, a pending write or an open picker on another administrator's changes.
  useEffect(() => {
    if (!showModelDirectory || !token || loading || orderDraftPending || mutating || pickerOpen) return;
    let background: AbortController | undefined;
    const stop = observeWorkspaceUpdates("models", () => {
      if (saving.current) return;
      background?.abort();
      background = new AbortController();
      void load(true, background.signal);
    });
    return () => { stop(); background?.abort(); };
  }, [showModelDirectory, token, loading, orderDraftPending, mutating, pickerOpen, load]);
  const filteredModels = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return assignedModels;
    return assignedModels.filter((model) => [
      model.name,
      model.modelName,
      model.provider,
      model.providerHost,
      model.channelLabel,
      ...model.priceLabels,
      ...model.costLabels,
    ].join(" ").toLowerCase().includes(normalized));
  }, [assignedModels, query]);
  const candidateModels = useMemo(() => {
    const normalized = pickerQuery.trim().toLowerCase();
    const candidates = currentSurface?.models.filter((model) => !model.assigned) || [];
    if (!normalized) return candidates;
    return candidates.filter((model) => [
      model.name,
      model.modelName,
      model.provider,
      model.providerHost,
      model.channelLabel,
      ...model.capabilityLabels,
    ].join(" ").toLowerCase().includes(normalized));
  }, [currentSurface, pickerQuery]);

  const saveEdit = useCallback(async (edit: WorkspaceEdit) => {
    if (!canManage || loading || saving.current) return false;
    const publication = catalog?.publication;
    if (!publication || publication.status === "unavailable") {
      setError("当前配置暂时无法确认，请重新读取。");
      return false;
    }
    const original = catalog?.surfaces.find(item => item.id === edit.surface);
    if (edit.action === "reorder" && original && orderBases.current[edit.surface] !== JSON.stringify(original.models.filter(m=>m.assigned).map(m=>m.id))) {
      setError("原模型列表或顺序已变化。已保留草稿，请放弃本次排序并按最新列表重新调整。");
      return false;
    }
    saving.current = true;
    setPending(edit);
    setNotice("");
    setError("");
    const read = ++catalogRead.current;
    try {
      let failure = "";
      try {
        const response = await fetch("/api/admin/workspace-models", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            ...edit,
            applyImmediately: true,
            expectedVersion: publication.status === "published" ? publication.version : 0,
          }),
          cache: "no-store",
        });
        const receipt = await responseJson<{ published?: boolean }>(response);
        if (!receipt.published) failure = "保存未生效，请刷新后重试。";
      } catch (cause) {
        failure = cause instanceof TypeError ? "连接中断，请核对模型列表。" : messageOf(cause);
      }
      // Reconcile even a lost acknowledgement. Never send the write twice.
      if (read !== catalogRead.current) return false;
      const readback = await load(true);
      if (!readback) {
        setError("暂时无法确认保存结果，请重新读取模型列表。");
        return false;
      }
      if (readback.access?.mode !== "manage") {
        setError("管理权限已失效，请重新解锁后核对模型列表。");
        return false;
      }
      if (!editMatchesCatalog(edit, readback)) {
        setError(failure || "模型列表已变化，请核对后再操作。");
        return false;
      }
      notifyWorkspaceUpdate(edit.kind);
      const source = workspaceCatalogReadbackSource(edit.surface);
      const assigned = readback.surfaces.find(item => item.id === edit.surface);
      const verifiedRead = catalogRead.current;
      if (source && assigned) {
        try {
          const response = await fetch("/api/admin/workspace-models?readback=" + encodeURIComponent(edit.surface), {
            headers: { Authorization: `Bearer ${token}` }, cache:"no-store", signal:AbortSignal.timeout(12000),
          });
          const { models } = await responseJson<{models:WorkspaceCatalogReadbackModel[]}>(response);
          const check = compareWorkspaceDirectory(assigned.models, models);
          if (verifiedRead === catalogRead.current) {
            if (!check.ok) setError("后台已保存，" + check.summary + "。请查看前台目录，无需重复保存。");
            else setNotice("已保存，" + check.summary);
          }
        } catch {
          if (verifiedRead === catalogRead.current) setError("后台已保存，前台目录暂未确认。请点「查看前台目录」重新核对。");
        }
      } else setNotice("已保存并核对后台列表");
      return true;
    } finally {
      saving.current = false;
      setPending(null);
    }
  }, [canManage, catalog, load, loading, token]);

  const toggleAssignment = async (model: WorkspaceModel, enabled: boolean) => {
    if (!canManage || mutating || draftOrders[surfaceId]) return;
    const saved = await saveEdit({ action: "assign", kind: model.kind, surface: surfaceId, modelId: model.id, enabled });
    if (!saved) return;
    if (enabled) setPickerOpen(false);
    // saveEdit reports the independently verified catalog result.
  };

  const stageOrder = (models: WorkspaceModel[]) => {
    if (!canManage || !currentSurface || models.length === 0) return;
    const targetSurface = currentSurface.id;
    orderBases.current[targetSurface] ??= JSON.stringify(currentSurface.models.filter(m=>m.assigned).map(m=>m.id));
    setDraftOrders((current) => ({ ...current, [targetSurface]: models.map((model) => model.id) }));
    setOrderSaveStates((current) => ({ ...current, [targetSurface]: "dirty" }));
    setError("");
    setNotice("");
  };

  const moveToIndex = (modelId: string, targetIndex: number) => {
    if (!canManage) return;
    const sourceIndex = assignedModels.findIndex((model) => model.id === modelId);
    if (sourceIndex < 0 || assignedModels.length < 2) return;
    const nextIndex = clampIndex(targetIndex, assignedModels.length);
    if (sourceIndex === nextIndex) return;
    const reordered = [...assignedModels];
    const [model] = reordered.splice(sourceIndex, 1);
    reordered.splice(nextIndex, 0, model);
    stageOrder(reordered);
  };

  const reorderRelative = (draggedId: string, targetId: string, position: "before" | "after") => {
    if (!canManage || !currentSurface || draggedId === targetId || query.trim()) return;
    const dragged = assignedModels.find((model) => model.id === draggedId);
    if (!dragged) return;
    const reordered = assignedModels.filter((model) => model.id !== draggedId);
    const targetIndex = reordered.findIndex((model) => model.id === targetId);
    if (targetIndex < 0) return;
    reordered.splice(position === "before" ? targetIndex : targetIndex + 1, 0, dragged);
    stageOrder(reordered);
  };

  const discardCurrentOrder = useCallback(() => {
    if (!currentSurface || currentOrderSaveState === "saving") return;
    const targetSurface = currentSurface.id;
    delete orderBases.current[targetSurface];
    setDraftOrders((current) => {
      const next = { ...current };
      delete next[targetSurface];
      return next;
    });
    setOrderSaveStates((current) => ({ ...current, [targetSurface]: "idle" }));
    setError("");
    setNotice("已恢复原顺序");
  }, [currentOrderSaveState, currentSurface]);

  const saveCurrentOrder = useCallback(async () => {
    if (!canManage || !currentSurface || saving.current || !["dirty", "failed"].includes(currentOrderSaveState)) return;
    const targetSurface = currentSurface.id;
    const modelIds = draftOrders[targetSurface] || [];
    if (modelIds.length === 0) return;
    setOrderSaveStates((current) => ({ ...current, [targetSurface]: "saving" }));
    const saved = await saveEdit({ action: "reorder", kind: currentSurface.kind, surface: targetSurface, modelIds });
    setOrderSaveStates((current) => ({ ...current, [targetSurface]: saved ? "saved" : "failed" }));
    if (!saved) return;
    delete orderBases.current[targetSurface];
    setDraftOrders((current) => {
      const next = { ...current };
      delete next[targetSurface];
      return next;
    });
    // Confirmation is emitted only after the saved order is read back.
  }, [canManage, currentOrderSaveState, currentSurface, draftOrders, saveEdit]);

  const specializedPanel = activeNav?.specializedTarget ? renderAdminTarget?.(activeNav.specializedTarget) : null;

  if (!activeNav) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-white px-6 py-12 text-center text-sm text-[#667085]">
        当前账号暂无可用工作台配置。
      </div>
    );
  }

  return (
    <div className={styles.root} data-workspace-config-root data-workspace-project={activeNav.id}>
      {(notice || error) && (
        <div role={error ? "alert" : "status"} data-tone={error ? "error" : "success"}
          className={layoutStyles.operationToast}>{error || notice}</div>
      )}
      {isStoryboard ? (
        <StoryboardConfigurationHeader memberHref={workspaceHref}
          activeSurface={surfaceId === "storyboard-video" ? "storyboard-video" : "storyboard-image"}
          onSelect={(surface) => {
            if (surface === surfaceId) return;
            setQuery("");
            setSelectedView({ project: "storyboard", view: surface });
          }} />
      ) : (
        <WorkspaceConfigurationOverview project={activeNav} memberHref={workspaceHref} />
      )}

      {activeNav.id === "video" && videoAppearance && <details className="mb-5 rounded-xl border border-[var(--border)] bg-[var(--card)]">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">视频页标题与样式</summary>
        <div className="px-3 pb-3">{videoAppearance}</div>
      </details>}

      {isMarketplaceNavigation && <MarketplaceNavigationAdminPanel
        key={token} token={token} canManage={canManage} canUnlock={hasModelWritePermission}
        onUnlock={onUnlock} onDirtyChange={onNavigationDirtyChange}
      />}
      {isPublishing ? <div className={styles.publishing} data-testid="publishing-workspace-settings">
        {publishingSettings || <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <h2 className="font-semibold">发布平台管理</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">当前账号缺少编辑发布平台所需的权限。</p>
        </section>}
        <section className={styles.panel} aria-label="发布中心进阶设置">
          <div className={styles.panelHead}>
            <div>
              <h3>发布智能体</h3>
              <p>配置智能体执行发布任务时所用的素材模型和运行设置。</p>
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.button} aria-expanded={showPublishingModels}
                onClick={() => setShowPublishingModels(open => !open)}>智能体素材模型</button>
              <button type="button" className={styles.button} aria-expanded={showNativePublishing}
                onClick={() => { if (!showNativePublishing || !nativePublishingDirty || window.confirm("放弃未保存的智能体设置？")) setShowNativePublishing(open => !open); }}>原生智能体设置</button>
            </div>
          </div>
          {showNativePublishing && <div className="mt-4">{nativePublishingSettings}</div>}
        </section>
      </div> : null}
      {!isMarketplaceNavigation && (!isPublishing || showPublishingModels) && (activeNav.embeddedTab ? (
        <section className="mt-4 min-w-0" data-workspace-embedded-tab={activeNav.embeddedTab}>
          {renderEmbeddedTab?.(activeNav.embeddedTab) ?? (
            <div className="rounded-lg border border-dashed border-[#d0d5dd] bg-[#f9fafb] px-6 py-12 text-center text-sm text-[#667085]">
              当前账号暂无该项配置的读取权限。
            </div>
          )}
        </section>
      ) : (
        <>
          {showModelDirectory && !isStoryboard && <header className={styles.directoryHeading}>
            <div>
              <h3>{isPublishing ? "智能体素材模型" : "模型目录与顺序"}</h3>
            </div>
            <button type="button" onClick={() => void load()} disabled={loading || mutating} className={styles.button}>
              <RefreshCw size={16} className={loading ? "animate-spin" : undefined} aria-hidden="true" />重新读取当前配置
            </button>
          </header>}

          {!isStoryboard && !activeNav.specializedTarget && (!commercePanel || commerceAdminLocked) && (surfaceTabs.length > 1 || activeNav.id === "commerce") && (
            <div role="tablist" aria-label="工作台视图" className={styles.surfaceTabs}>
              {activeNav.id === "commerce" && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={commerceAdminView}
                  data-testid="workspace-tab-commerce-admin"
                  onClick={() => goCommerceView("commerce-admin")}
                >
                  带货创作后台
                </button>
              )}
              {surfaceTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={!commerceAdminView && effectiveView === tab.id}
                  data-testid={`workspace-tab-surface-${tab.id}`}
                  onClick={() => commerceProject ? goCommerceView(tab.id) : setSelectedView({ project: activeNav.id, view: tab.id })}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {activeNav.specializedTarget ? (
            <section className="mt-4 min-w-0 space-y-4" id="workspace-specialized">
              {activeNav.id === "tools" && <WorkspaceToolboxStatus token={token} refreshKey={toolboxRefreshKey} unlocked={toolboxUnlocked} onUnlock={onUnlock} />}
              {!scopedDesign && <div className="mb-5 border-b border-[#eaecf0] pb-4">
                <h3 className="text-base font-bold text-[#172033]">{SPECIALIZED_COPY[activeNav.specializedTarget].title}</h3>
                <p className="mt-1 text-sm leading-6 text-[#667085]">{SPECIALIZED_COPY[activeNav.specializedTarget].body}</p>
              </div>}
              {specializedPanel || <p className="rounded-md border border-[var(--border)] p-4 text-sm text-[var(--muted-foreground)]">当前账号无此项管理权限。</p>}
            </section>
          ) : commerceAdminView ? (
            <section className="mt-4 min-w-0" data-workspace-commerce-admin id="workspace-editor">
              {commercePanel ? <CommerceModelTools.Provider value={{items:surfaceTabs,open:goCommerceView}}>{commercePanel}</CommerceModelTools.Provider> : (
                <div className="rounded-lg border border-dashed border-[#d0d5dd] bg-[#f9fafb] px-6 py-12 text-center text-sm text-[#667085]">
                  当前账号没有带货创作后台的管理权限。
                </div>
              )}
            </section>
          ) : (
            <section className={isStoryboard ? storyboardStyles.directory : "mt-2 min-w-0"} id="workspace-editor">
              {isStoryboard && <header className={storyboardStyles.directoryHead}>
                <h3>模型目录与顺序</h3>
                <div className={storyboardStyles.directoryTools}>
                  <button type="button" onClick={() => void load()} disabled={loading || mutating} className={styles.button}>
                    <RefreshCw size={15} className={loading ? "animate-spin" : undefined} aria-hidden="true" />重新读取
                  </button>
                </div>
              </header>}
              <div className={`overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)] ${isStoryboard ? storyboardStyles.modelPanel : ""}`}>
                <div className={styles.modelToolbar}>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-[#172033]">{currentSurface?.label || "模型配置"}</h3>
                      {currentSurface && <span className="text-xs font-medium text-[var(--muted-foreground)]">已添加 {assignedModels.length} 个</span>}
                    </div>
                    <p className={styles.modelDescription}>{currentSurface?.description}</p>
                  </div>
                  <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
                    {activeNav.id === "video" && <ProviderConcurrencyDialog token={token} unlocked={canManage}
                      canEdit={hasModelWritePermission} onUnlock={onUnlock} />}
                    <div className="relative w-full sm:w-64">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98a2b3]" />
                      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索已添加模型" className="h-10 w-full rounded-md border border-[#d0d5dd] bg-white py-2 pl-9 pr-3 text-sm text-[#344054] outline-none focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/10" />
                    </div>
                    {currentSurface && <WorkspaceCatalogReadback key={currentSurface.id} surface={currentSurface.id} token={token} assigned={currentSurface.models} />}
                    <button
                      ref={addButton}
                      type="button"
                      onClick={() => { setPickerQuery(""); setPickerOpen(true); }}
                      disabled={!canManage || !currentSurface || loading || mutating || Boolean(draftOrders[surfaceId])}
                      title={canManage ? "从模型池选择并添加到当前项目" : "解锁敏感操作后可添加模型"}
                      className={styles.primary + " min-h-10 px-4"}
                    >
                      <Plus className="h-4 w-4" />从模型池添加
                    </button>
                  </div>
                </div>

                {canManage && query.trim() && <div className="border-b border-[#fedf89] bg-[#fffaeb] px-4 py-2 text-xs text-[#93370d]">清空搜索词后可拖拽完整模型列表。置顶、序号和上下移动仍可使用。</div>}
                {!canManage && currentSurface && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5 text-sm">
                  <span>{hasModelWritePermission ? "解锁后可添加、移除模型并保存当前工作台排序。" : "当前账号可查看目录，保存需要模型管理权限。"}</span>
                  {hasModelWritePermission && onUnlock && <button type="button" className="rounded-md border border-[var(--border)] px-3 py-1.5" onClick={onUnlock}>解锁后编辑</button>}
                </div>}

                {canManage && currentSurface && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 ${currentOrderSaveState === "dirty" ? "border-[#fedf89] bg-[#fffaeb]" : currentOrderSaveState === "failed" ? "border-[#fecdca] bg-[#fef3f2]" : "border-[#eaecf0] bg-[#f9fafb]"}`}
                    data-testid="workspace-model-order-save-bar"
                    data-surface-id={currentSurface.id}
                    data-save-state={currentOrderSaveState}
                  >
                    <div>
                      <p className="text-sm text-[#475467]">
                        {currentOrderSaveState === "dirty" ? "排序已调整，请保存或放弃修改后再增删模型。"
                          : currentOrderSaveState === "saving" ? "正在保存排序…"
                          : currentOrderSaveState === "failed" ? "排序未确认，已保留修改。"
                          : "拖动模型或输入序号调整顺序"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={discardCurrentOrder}
                        disabled={!["dirty", "failed"].includes(currentOrderSaveState) || mutating}
                        className="rounded-md border border-[#d0d5dd] bg-white px-3 py-2 text-xs font-semibold text-[#475467] hover:bg-[#f9fafb] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        放弃修改
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveCurrentOrder()}
                        disabled={!["dirty", "failed"].includes(currentOrderSaveState) || mutating || loading}
                        data-testid="workspace-model-order-save"
                        className={styles.primary + " min-w-24"}
                      >
                        {currentOrderSaveState === "saving" && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                        {currentOrderSaveState === "saving" ? "保存中…" : "保存排序"}
                      </button>
                    </div>
                  </div>
                )}

                {loading && !currentSurface ? (
                  <div className="flex items-center justify-center gap-2 py-20 text-sm text-[#667085]"><RefreshCw className="h-4 w-4 animate-spin" />读取模型配置</div>
                ) : !currentSurface ? (
                  <div className="px-4 py-10 text-center text-sm text-[var(--muted-foreground)]">
                    {error ? "模型配置暂时无法读取，请点「重新读取」。" : "当前项目暂无可读取的模型目录。"}
                  </div>
                ) : (
                  <div className="overflow-x-auto [overflow-anchor:none]" aria-busy={mutating}>
                    <table className="w-full min-w-[810px] table-fixed text-left text-sm">
                      <thead className="bg-[#f9fafb] text-sm font-semibold text-[#475467]">
                        <tr>
                          {canManage && <th className="w-[98px] px-4 py-3">操作</th>}
                          <th className="w-[36%] px-4 py-3">{canManage ? "模型 / 渠道 / 价格" : "模型信息"}</th>
                          <th className="px-4 py-3">能力与限制</th>
                          <th className="w-[15%] px-4 py-3">状态</th>
                          <th className={canManage ? "w-[175px] px-3 py-3" : "w-[82px] px-3 py-3"}>顺序</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredModels.map((model) => {
                          const assignedIndex = assignedModels.findIndex((entry) => entry.id === model.id);
                          const sorting = mutating || loading;
                          const dropActive = dragOver?.id === model.id;
                          return (
                            <tr
                              key={model.id}
                              data-model-row={canManage ? model.id : undefined}
                              onDragOver={(event) => {
                                if (!canManage || !model.assigned || !draggedModelId || query.trim()) return;
                                event.preventDefault();
                                const bounds = event.currentTarget.getBoundingClientRect();
                                setDragOver({ id: model.id, position: event.clientY < bounds.top + bounds.height / 2 ? "before" : "after" });
                              }}
                              onDrop={(event) => {
                                if (!canManage) return;
                                event.preventDefault();
                                if (draggedModelId && dragOver) reorderRelative(draggedModelId, model.id, dragOver.position);
                                setDraggedModelId("");
                                setDragOver(null);
                              }}
                              className={`min-h-[112px] border-t border-[#eaecf0] align-middle transition-colors ${dropActive ? (dragOver?.position === "before" ? "shadow-[inset_0_2px_0_#2563eb]" : "shadow-[inset_0_-2px_0_#2563eb]") : "hover:bg-[#fcfcfd]"}`}
                            >
                              {canManage && <td className="px-4 py-3">
                                <button
                                  data-model-assignment={model.id}
                                  type="button"
                                  disabled={mutating || loading || Boolean(draftOrders[surfaceId])}
                                  aria-label="从当前页面移除"
                                  onClick={(event) => { if (event.detail < 2) void toggleAssignment(model, false); }}
                                  className="rounded-md border border-[#fda29b] bg-white px-3 py-2 text-xs font-semibold text-[#b42318] hover:bg-[#fef3f2] disabled:opacity-50"
                                  title="只从当前页面移除，不影响模型资源池或其他页面"
                                >
                                  移除
                                </button>
                              </td>}
                              <td className="px-4 py-3">
                                <div className="flex items-start gap-3">
                                  <ModelBadge
                                    name={model.name}
                                    avatarUrl={model.icon_url}
                                    identity={[model.modelName, model.provider]}
                                    availability={model.publishable ? "ready" : "unavailable"}
                                  />
                                  <div className="min-w-0 flex-1">
                                <p className="line-clamp-2 font-semibold leading-5 text-[#172033]">{model.name}</p>
                                {canManage && <p className="mt-1 line-clamp-2 break-all text-xs leading-5 text-[#667085]">{model.modelName}</p>}
                                {canManage && <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 text-[#475467]">
                                  <span>{model.channelLabel || model.provider || "渠道待配置"}</span>
                                  {model.providerUrl && (
                                    <a href={model.providerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-[#175cd3] hover:underline">
                                      {model.providerHost || "服务商网站"}<ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}
                                </div>}
                                <p className="mt-1 text-xs leading-5 text-[#067647]">{model.priceLabels.join(" · ") || "售价待配置"}</p>
                                {canManage && <p className="text-xs leading-5 text-[#667085]">{model.costLabels.join(" · ") || "成本待配置"}</p>}
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex max-w-xl flex-wrap gap-1.5">
                                  {model.capabilityLabels.map((label) => <span key={label} className="rounded border border-[#d0d5dd] bg-white px-2 py-1 text-xs text-[#475467]">{label}</span>)}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                {model.publishable ? (
                                  <p className="flex items-center gap-1.5 text-xs font-medium text-[#475467]"><ShieldCheck className="h-3.5 w-3.5 text-[#067647]" />已加入本页</p>
                                ) : (
                                  <div className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-xs leading-5 text-[#93370d]">
                                    <p className="font-semibold">已添加，但当前不可提交</p>
                                    <p>{publicVideoModelCompatibilityMessage(model.compatibilityCode) || model.availabilityMessage || "当前配置不可用"}</p>
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-3">
                                {canManage ? <div className="flex items-center gap-1">
                                    <span
                                      draggable={!sorting && !query.trim()}
                                      onDragStart={(event) => {
                                        setDraggedModelId(model.id);
                                        event.dataTransfer.effectAllowed = "move";
                                        event.dataTransfer.setData("text/plain", model.id);
                                      }}
                                      onDragEnd={() => { setDraggedModelId(""); setDragOver(null); }}
                                      title={query.trim() ? "清空搜索词后可拖拽" : "拖动排序"}
                                      className={`inline-flex h-8 w-6 shrink-0 items-center justify-center rounded border border-[#d0d5dd] bg-white text-[#667085] ${query.trim() ? "cursor-not-allowed opacity-40" : "cursor-grab active:cursor-grabbing"}`}
                                    >
                                      <GripVertical className="h-4 w-4" />
                                    </span>
                                    <input
                                      key={`${surfaceId}:${model.id}:${assignedIndex}`}
                                      type="number"
                                      min={1}
                                      max={assignedModels.length}
                                      defaultValue={assignedIndex + 1}
                                      aria-label={`${model.name} 排序序号`}
                                      disabled={sorting}
                                      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                                      onBlur={(event) => {
                                        const next = Number.parseInt(event.currentTarget.value, 10);
                                        if (Number.isFinite(next)) moveToIndex(model.id, next - 1);
                                        else event.currentTarget.value = String(assignedIndex + 1);
                                      }}
                                      className="h-8 w-10 shrink-0 rounded border border-[#d0d5dd] bg-white px-1 text-center text-xs font-semibold text-[#344054] outline-none focus:border-[#2563eb]"
                                    />
                                    <button type="button" title="置顶" disabled={assignedIndex <= 0 || sorting} onClick={() => moveToIndex(model.id, 0)} className="inline-flex h-8 w-7 shrink-0 items-center justify-center rounded border border-[#d0d5dd] bg-white text-[#475467] hover:bg-[#f9fafb] disabled:opacity-30"><Pin className="h-3.5 w-3.5" /></button>
                                    <button type="button" title="上移" disabled={assignedIndex <= 0 || sorting} onClick={() => moveToIndex(model.id, assignedIndex - 1)} className="inline-flex h-8 w-7 shrink-0 items-center justify-center rounded border border-[#d0d5dd] bg-white text-[#475467] hover:bg-[#f9fafb] disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                                    <button type="button" title="下移" disabled={assignedIndex < 0 || assignedIndex >= assignedModels.length - 1 || sorting} onClick={() => moveToIndex(model.id, assignedIndex + 1)} className="inline-flex h-8 w-7 shrink-0 items-center justify-center rounded border border-[#d0d5dd] bg-white text-[#475467] hover:bg-[#f9fafb] disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                                </div> : <span className="text-xs font-semibold text-[#667085]">第 {assignedIndex + 1} 位</span>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {filteredModels.length === 0 && <div className="space-y-2 px-4 py-10 text-center text-sm text-[#667085]">
                      <p>{assignedModels.length ? "没有匹配的模型" : "当前页面尚未添加模型"}</p>
                      {assignedModels.length > 0 && query.trim() && <button type="button" className={styles.button} onClick={() => setQuery("")}>清除搜索</button>}
                    </div>}
                  </div>
                )}
              </div>

              {!isStoryboard && <div className="mt-4 flex items-start gap-2 text-xs leading-5 text-[#667085]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#079455]" />
                普通用户目录和生成接口会再次核对项目分配、能力合同与验收状态；绕过界面也不能提交不匹配模型。
              </div>}
            </section>
          )}
        </>
      ))}
      {canManage && currentSurface && (
        <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
          <DialogContent showCloseButton={false} overlayClassName="z-[120]"
            className={styles.root + " z-[121] flex max-h-[86vh] flex-col gap-0 overflow-hidden rounded-xl border border-[#d0d5dd] bg-white p-0 shadow-2xl sm:max-w-4xl"}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              addButton.current?.focus({ preventScroll: true });
            }}>
            <div className="flex items-start justify-between gap-4 border-b border-[#eaecf0] px-5 py-4">
              <div>
                <DialogTitle className="text-lg font-bold text-[#172033]">从模型池添加</DialogTitle>
                <DialogDescription className="mt-1 text-sm leading-6 text-[#667085]">
                  添加到{currentSurface.label}。{isVideoCatalogDisplaySurface(currentSurface.id)
                    ? "输入不兼容或能力待核验的模型会显示原因并禁用生成。"
                    : "仅列出符合当前工作台要求的模型。"}
                </DialogDescription>
              </div>
              <button type="button" onClick={() => setPickerOpen(false)} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[#667085] hover:bg-[#f2f4f7]" aria-label="关闭模型选择器"><X className="h-5 w-5" /></button>
            </div>
            <div className="border-b border-[#eaecf0] px-5 py-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98a2b3]" />
                <input autoFocus value={pickerQuery} onChange={(event) => setPickerQuery(event.target.value)} placeholder="搜索模型、渠道或能力" className="h-11 w-full rounded-md border border-[#d0d5dd] bg-white py-2 pl-9 pr-3 text-sm text-[#344054] outline-none focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/10" />
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
              {candidateModels.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {candidateModels.map((model) => (
                    <article key={model.id} data-model-candidate={model.id} className="flex min-h-40 flex-col rounded-lg border border-[#d0d5dd] bg-white p-4 hover:border-[#84adff] hover:shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <ModelBadge
                          name={model.name}
                          avatarUrl={model.icon_url}
                          identity={[model.modelName, model.provider]}
                          availability={model.publishable ? "ready" : "unavailable"}
                        />
                        <div className="min-w-0 flex-1">
                          <h4 className="line-clamp-2 text-sm font-bold leading-5 text-[#172033]">{model.name}</h4>
                          <p className="mt-1 truncate text-xs text-[#667085]">{model.channelLabel || model.provider || model.modelName}</p>
                        </div>
                        <button type="button" disabled={mutating || loading} onClick={() => void toggleAssignment(model, true)}
                          className={styles.primary + " shrink-0"}>
                          {pending?.action === "assign" && pending.modelId === model.id ? "添加中…" : <><Plus className="h-3.5 w-3.5" />添加</>}
                        </button>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {model.capabilityLabels.map((label) => <span key={label} className="rounded border border-[#d0d5dd] bg-[#f9fafb] px-2 py-1 text-xs text-[#475467]">{label}</span>)}
                      </div>
                      {!model.publishable && <p className="mt-2 text-xs leading-5 text-[#93370d]">加入后展示，当前不可提交：{publicVideoModelCompatibilityMessage(model.compatibilityCode) || model.availabilityMessage || "当前配置不可用"}</p>}
                      <p className="mt-auto pt-3 text-xs leading-5 text-[#067647]">{model.priceLabels.join(" · ") || "价格已在资源池配置"}</p>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="flex min-h-52 flex-col items-center justify-center text-center">
                  <PackageSearch className="h-8 w-8 text-[#98a2b3]" />
                  <p className="mt-3 text-sm font-semibold text-[#344054]">{pickerQuery.trim() ? "没有匹配的未添加模型" : "没有其他可添加模型"}</p>
                  <p className="mt-1 text-xs leading-5 text-[#667085]">{pickerQuery.trim() ? "请调整搜索词或清空搜索。"
                    : isVideoCatalogDisplaySurface(currentSurface.id) ? "当前符合目录展示条件的模型均已添加；隐藏、退役或被限制的模型仍受资源池规则保护。"
                    : "不兼容当前页面的模型不会出现在这里，也不会被停用。"}</p>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
