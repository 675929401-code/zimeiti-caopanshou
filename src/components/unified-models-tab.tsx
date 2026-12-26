"use client";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { removeModelRow, type RemovalNotice } from "./admin/model-row-removal";
import { ArrowUpDown, ArrowUpRight, AudioLines, Ellipsis, FileText, Image as ImageIcon, ListFilter, MessageCircle, Plus, Search, Video, X } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CatalogColumns, ChannelTitle, ModelCatalogRow } from "./admin/model-catalog-row";
import { catalogIdentity } from "./admin/model-catalog-display";
import { defaultScope, deploymentKey, inScope, needsCheck, pricingIssue, type ModelCheck } from "./admin/model-maintenance";
import { ModelFilters } from "./admin/model-maintenance-panel";
import { ModelBadge } from "./model-badge";
import styles from "./admin/model-catalog.module.css";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { modelMutationAttempt, type ModelMutationAttempt } from "@/components/admin/model-mutation-request";
import UnifiedModelDialog from "./unified-model-dialog";
import { ModelExchangePanel } from "@/components/admin/model-exchange-panel";
import { isExchangeType, portableExchangeRow } from "@/lib/model-exchange";
import PlatformConfigurationReleasePanel from "./admin/PlatformConfigurationReleasePanel";
import ModelCandidateNotice, { type ModelCandidateNoticeState } from "./admin/ModelCandidateNotice";
import { readModelCandidateReceipt, modelCandidateRequestUncertain, modelCandidateSaveMessage } from "./admin/model-candidate-receipt";
import { modelConnectionSummary, modelRelayChannelLetter } from "@/lib/model-connection-summary";
import { checkBillingChange, textRateWarnings } from "./admin/model-billing-change";
import { normalizeDisplayText } from "@/lib/display-normalization";

// ── 模型类型定义 ──
type ModelType = "drawing" | "text" | "video" | "extract";

function modelCatalogChannel(model: UnifiedModel) {
  const connection = modelConnectionSummary(model.api_endpoint || model.proxy_url || model.endpoint || "", model.api_protocol_config);
  const letter = modelRelayChannelLetter(connection.host);
  if (letter) return {
    id: letter, rank: letter.charCodeAt(0), label: `渠道 ${letter}`,
    name: connection.provider.replace(/ · 渠道[A-Z]$/u, ""),
  };
  if (connection.kind === "relay" || connection.kind === "hosted") {
    return { id: connection.host, rank: 100, label: connection.provider, name: "" };
  }
  if (connection.kind === "official") return { id: "official", rank: 110, label: "官方直连", name: "" };
  if (connection.kind === "selfhost") return { id: "selfhost", rank: 120, label: "本机自部署", name: "" };
  return { id: "unconfigured", rank: 130, label: "待配置渠道", name: "" };
}

// ── 插件项定义（用于插件选择器） ──
interface PluginItem {
  id: string;
  name: string;
  type: string;
  subtype: string;
  role: string;
  description: string;
  is_active: boolean;
  price_per_use: number;
  cost_price: number;
  price_unit: string;
}

export interface UnifiedModel {
  impact?: { agentCount?: number | null; workspaces?: string[] | null };
  duration_seconds?: number;
  supports_image_input?: boolean;
  requires_image?: boolean;
  validation?: {
    passed: boolean;
    fingerprint_current: boolean;
    validated_at?: string | null;
    latency_ms?: number | null;
    input_tokens?: number | null;
    output_tokens?: number | null;
    reason?: string;
  };
  id: string;
  model_name: string;
  name?: string;
  model_type: ModelType;
  display_name?: string;
  icon_url?: string;
  description?: string;
  is_active: boolean;
  is_hidden?: boolean;
  setup_issue?: string;
  dedicated_config?: boolean;
  sort_order: number;
  // 计费
  billing_mode?: string;
  billing_unit?: string;
  tiered_price?: boolean;
  token_billing_enabled?: boolean;
  cost_per_use?: number;
  cost_price?: number;
  selling_price?: number;
  price_per_use?: number;
  currency?: string;
  // 模型配置
  api_endpoint?: string;
  endpoint?: string;
  api_key?: string;
  api_key_configured?: boolean;
  provider?: string;
  model_id?: string;
  protocol?: string;
  max_context_tokens?: number;
  max_reply_tokens?: number;
  timeout?: number;
  updated_at?: string;
  frequency_limit?: number;
  // 对话模型专属
  deep_thinking_type?: number;
  enable_web_search?: boolean;
  proxy_url?: string;
  temperature?: number;
  category?: string;
  user_access?: string;
  deduct_deep_think?: number;
  max_context_rounds?: number;
  response_format?: string;
  token_rounding_unit?: number;
  input_cost_per_million?: number;
  output_cost_per_million?: number;
  cached_cost_per_million?: number;
  profit_margin?: number;
  admin_notes?: string;
  // 统计
  usage_count?: number;
  total_tokens_used?: number;
  // 绘图模型专属
  default_size?: string;
  supported_sizes?: string[];
  // 视频模型专属
  default_duration?: number;
  max_duration?: number;
  api_protocol_config?: Record<string, unknown>;
  // 通道/健康
  channel_name?: string;
  channel_id?: string;
  agent_id?: string;
  protocol_type?: string;
  system_prompt?: string;
  image_parsing?: string;
  file_parsing?: string;
}

interface CredentialHealthPayload {
  credentials: ModelCheck[];
}

const MODEL_TYPE_CONFIG = {
  drawing: { label: "绘图模型", Icon: ImageIcon },
  text: { label: "对话模型", Icon: MessageCircle },
  video: { label: "视频模型", Icon: Video },
  extract: { label: "文案提取", Icon: FileText },
};

interface Props {
  voicePoolActive: boolean;
  onVoicePoolChange: (active: boolean) => void;
  voicePanel: React.ReactNode;
  onConfigureWorkspace?: () => void;
  onUnlock?: () => void;
  token: string | null;
  onModelsChange?: () => void;
  onPendingChange?: (pending: boolean) => void;
  /** 允许新增、编辑、删除、排序、检查连接和发布模型配置。 */
  canManageModels?: boolean;
  /** 允许读取和管理插件名称、价格、激活状态及插件配置。 */
  canManagePlugins?: boolean;
  /** 允许读取和保存文案提取等平台计费规则。 */
  canManagePaymentSettings?: boolean;
}

function toReadOnlyModel(model: UnifiedModel): UnifiedModel {
  return {
    id: String(model.id),
    model_name: "",
    name: model.name || model.display_name || "未命名模型",
    model_type: model.model_type,
    display_name: model.display_name,
    icon_url: model.icon_url,
    description: model.description,
    is_active: model.is_active,
    is_hidden: model.is_hidden,
    sort_order: model.sort_order,
    billing_mode: model.billing_mode,
    billing_unit: model.billing_unit,
    tiered_price: model.tiered_price,
    token_billing_enabled: model.token_billing_enabled,
    selling_price: model.selling_price,
    price_per_use: model.price_per_use,
    currency: model.currency,
    category: model.category,
    user_access: model.user_access,
    default_size: model.default_size,
    supported_sizes: model.supported_sizes,
    default_duration: model.default_duration,
    max_duration: model.max_duration,
  };
}

function withoutModelSecret(model: UnifiedModel): UnifiedModel {
  const next = { ...model };
  delete next.api_key;
  return next;
}

export default function UnifiedModelsTab({
  voicePoolActive, onVoicePoolChange, voicePanel,
  token,
  onModelsChange, onPendingChange,
  onConfigureWorkspace,
  onUnlock,
  canManageModels = false,
  canManagePlugins = false,
  canManagePaymentSettings = false,
}: Props) {
  // ── 状态 ──
  const [models, setModels] = useState<UnifiedModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeType, setActiveType] = useState<ModelType>("video");
  const [showDialog, setShowDialog] = useState(false);
  const [showExchange, setShowExchange] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [dedicated, setDedicated] = useState(false);
  const [editingModel, setEditingModel] = useState<UnifiedModel | null>(null);
  const [modelDraft, setModelDraft] = useState<Record<string, unknown> | null>(null);
  const [dialogModelType, setDialogModelType] = useState<ModelType>("video");
  const [searchQuery, setSearchQuery] = useState("");
  const [channelByType, setChannelByType] = useState<Partial<Record<ModelType, string>>>({});
  const [reviewOnly, setReviewOnly] = useState(false);
  const [scope, setScope] = useState(defaultScope);
  const [currentVersion, setCurrentVersion] = useState<number | null>(null);
  const [showOrderView, setShowOrderView] = useState(false);
  const [testingModelId, setTestingModelId] = useState<string | null>(null);
  const [credentialHealth, setCredentialHealth] = useState<CredentialHealthPayload | null>(null);
  const [credentialHealthError, setCredentialHealthError] = useState("");
  const versionsTrigger = useRef<HTMLButtonElement>(null);
  const [deploymentRemoved, setDeploymentRemoved] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [removal, setRemoval] = useState<RemovalNotice | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [emptyChannel, setEmptyChannel] = useState<Partial<Record<ModelType, ReturnType<typeof modelCatalogChannel>>>>({});
  useEffect(() => {
    if (!removal || removal.error) return;
    const id = window.setTimeout(() => setRemoval(null), 3300);
    return () => window.clearTimeout(id);
  }, [removal]);
  const [modelPoolReleaseRefreshKey, setModelPoolReleaseRefreshKey] = useState(0);
  const [focusReleaseId, setFocusReleaseId] = useState<string | null>(null);
  const [focusConfigurationId, setFocusConfigurationId] = useState("");
  const [candidateNotice, setCandidateNotice] = useState<ModelCandidateNoticeState | null>(null);
  const [candidateSaving, setCandidateSaving] = useState(false);
  const [candidateUncertain, setCandidateUncertain] = useState(false);
  const [modelSaveError, setModelSaveError] = useState("");
  const candidateWriteLock = useRef(false);
  const saveAttempt = useRef<ModelMutationAttempt | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const configurationId = params.get("deployment");
    if (configurationId && /^cfg_[0-9a-f]{12}$/u.test(configurationId)) setFocusConfigurationId(configurationId);
    const candidateId = params.get("candidateId");
    if (candidateId && /^[a-f0-9-]{36}$/iu.test(candidateId)) { setFocusReleaseId(candidateId); setVersionsOpen(true); }
  }, []);
  const [quickAddText, setQuickAddText] = useState("");
  const [quickAddBusy, setQuickAddBusy] = useState(false);
  const [quickAddMsg, setQuickAddMsg] = useState("");
  const [extractPrice, setExtractPrice] = useState<string>("");
  const [extractBaseline, setExtractBaseline] = useState("");
  const [pluginError, setPluginError] = useState(false);
  const [extractPriceSaving, setExtractPriceSaving] = useState(false);
  // 插件选择器状态
  const [singleTextPlugins, setSingleTextPlugins] = useState<PluginItem[]>([]);
  const [batchTextPlugins, setBatchTextPlugins] = useState<PluginItem[]>([]);
  const [videoPlugins, setVideoPlugins] = useState<PluginItem[]>([]);
  const [coverPlugins, setCoverPlugins] = useState<PluginItem[]>([]);
  const [pluginsLoading, setPluginsLoading] = useState(false);
  const [pluginSaving, setPluginSaving] = useState<string | null>(null); // "shared" | "cover"
  // 本地选择状态（选择后需点击保存才生效）
  const [selectedSingleTextPluginId, setSelectedSingleTextPluginId] = useState<string>("");

  // ── 拖拽排序状态 ──
  const [draggedModelId, setDraggedModelId] = useState<string | null>(null);
  const [dragOverModelId, setDragOverModelId] = useState<string | null>(null);
  // 排序先留在页面草稿中；只有显式保存并完成候选校验、预览和发布后才算持久化。
  const [pendingOrderType, setPendingOrderType] = useState<ModelType | null>(null);
  const [pendingOrders, setPendingOrders] = useState<Array<{ id: string; sort_order: number }>>([]);
  const [orderSaveState, setOrderSaveState] = useState<"idle" | "dirty" | "saving" | "saved" | "failed">("idle");
  const [dragOverPosition, setDragOverPosition] = useState<"before" | "after">("before");

  const authHeaders = useMemo<Record<string, string>>(
    () => token ? { Authorization: `Bearer ${token}` } : {} as Record<string, string>,
    [token],
  );

  const pending = Boolean(pendingOrderType || candidateSaving || candidateUncertain || showDialog
    || pluginSaving || extractPriceSaving || extractBaseline !== extractPrice);
  useEffect(() => { onPendingChange?.(pending); }, [onPendingChange, pending]);
  useEffect(() => () => onPendingChange?.(false), [onPendingChange]);
  const [catalogError, setCatalogError] = useState(false);
  const activeRead = useRef<AbortController | null>(null);
  const modelRead = useRef(0);
  const pluginRead = useRef(0);

  // ── 加载模型列表 ──
  const loadModels = useCallback(async (expectedId?: string, inspect = false) => {
    const read = ++modelRead.current;
    activeRead.current?.abort();
    if (!token) return false;
    const controller = new AbortController();
    activeRead.current = controller;
    const options = { headers: authHeaders, cache: "no-store" as const, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) };
    setCatalogError(false);
    setLoading(true);
    setCredentialHealthError("");
    setCurrentVersion(null);
    setCredentialHealth(null);
    if (!canManageModels) {
      setModels(current => current.filter(m => !m.setup_issue && !m.dedicated_config).map(toReadOnlyModel));
      setCredentialHealth(null);
      setVersionsOpen(false);
      setPasteOpen(false);
      setRemoval(null);
    }
    try {
      if (canManageModels && focusConfigurationId) {
        void fetch("/api/admin/credential-health", options).then(async response => {
          if (!response.ok) throw new Error();
          const data = await response.json();
          if (!Array.isArray(data?.credentials)) throw new Error();
          if (read === modelRead.current) setCredentialHealth(data);
        }).catch(() => {
          if (read !== modelRead.current) return;
          setCredentialHealth(null);
          setCredentialHealthError("凭据安全状态读取失败");
        });
      }
      const res = await fetch("/api/admin/models", options);
      const data = res.ok ? await res.json() : null;
      if (read !== modelRead.current) return false;
      if ((canManageModels && data?.access?.mode === "read") || !Array.isArray(data?.models) || data.models.some((m: UnifiedModel) => !m?.id || !m.model_type)) throw new Error();
      if (canManageModels && expectedId && data.currentRelease?.id !== expectedId) throw new Error("发布版本与目录不一致");
      // Read private credential diagnostics only when the operator asks for them.
      if (canManageModels && inspect && !focusConfigurationId) {
        try {
          const response = await fetch("/api/admin/credential-health", options);
          const snapshot = response.ok ? await response.json() : null;
          if (read !== modelRead.current) return false;
          if (!Array.isArray(snapshot?.credentials)) throw new Error();
          setCredentialHealth(snapshot);
        } catch {
          if (read !== modelRead.current) return false;
          setCredentialHealthError("凭据与验证状态暂时无法读取");
        }
      }
      if (canManageModels && Number.isSafeInteger(data.currentRelease?.version)) setCurrentVersion(data.currentRelease.version);
      const nextModels = (data.models as UnifiedModel[]).map(withoutModelSecret);
      setModels(canManageModels ? nextModels : nextModels.map(toReadOnlyModel));
      return true;
    } catch {
      if (read === modelRead.current) {
        setCatalogError(true);
        setModels([]);
      }
      return false;
    } finally {
      if (read === modelRead.current) setLoading(false);
    }
  }, [authHeaders, token, canManageModels, focusConfigurationId]);

  useEffect(() => {
    void loadModels();
    return () => { modelRead.current += 1; activeRead.current?.abort(); };
  }, [loadModels]);

  useEffect(() => {
    if (canManageModels) return;
    setRecoveryOpen(false);
    setShowDialog(false);
    setEditingModel(null);
    setQuickAddText("");
    setQuickAddMsg("");
    setDraggedModelId(null);
    setDragOverModelId(null);
    setPendingOrderType(null);
    setPendingOrders([]);
    setOrderSaveState("idle");
  }, [canManageModels]);

  // ── 加载插件（三合一提取 + 封面） ──
  // 视频、单条文案、批量与搜索共用 active coze_multifunction_extract。
  // 仅统一配置区负责激活；其余能力只展示同一运行状态，避免角色漂移。
  const loadPlugins = useCallback(async () => {
    const read = ++pluginRead.current;
    if (!token || !canManagePlugins) {
      setPluginsLoading(false);
      setSingleTextPlugins([]);
      setBatchTextPlugins([]);
      setVideoPlugins([]);
      setCoverPlugins([]);
      setSelectedSingleTextPluginId("");
      return;
    }
    setPluginsLoading(true);
    setPluginError(false);
    try {
      const [sharedExtractRes, coverRes] = await Promise.all([
        fetch("/api/admin/plugins?role=coze_multifunction_extract", { headers: authHeaders }),
        fetch("/api/admin/plugins?role=cover_workflow", { headers: authHeaders }),
      ]);
      const [sharedExtract, cover] = await Promise.all([
        sharedExtractRes.ok ? sharedExtractRes.json() : null,
        coverRes.ok ? coverRes.json() : null,
      ]);
      if (read !== pluginRead.current) return;
      if (!Array.isArray(sharedExtract?.plugins) || !Array.isArray(cover?.plugins)) throw new Error();
      if (sharedExtract) {
        const plugins = (sharedExtract.plugins || []) as PluginItem[];
        setSingleTextPlugins(plugins);
        setBatchTextPlugins(plugins);
        setVideoPlugins(plugins);
        // 同步本地选择状态为当前生效的插件
        const activePlugin = plugins.find(p => p.is_active);
        setSelectedSingleTextPluginId(activePlugin?.id || plugins[0]?.id || "");
      }
      setCoverPlugins(cover.plugins);
      return { shared: sharedExtract.plugins as PluginItem[], cover: cover.plugins as PluginItem[] };
    } catch {
      if (read === pluginRead.current) {
        setPluginError(true);
        setCoverPlugins([]);
        setSingleTextPlugins([]);
        setBatchTextPlugins([]);
        setVideoPlugins([]);
      }
    }
    finally {
      if (read === pluginRead.current) setPluginsLoading(false);
    }
  }, [authHeaders, token, canManagePlugins]);

  useEffect(() => {
    void loadPlugins();
    return () => { pluginRead.current += 1; };
  }, [loadPlugins]);

  // ── 保存插件切换（带role，确保互斥逻辑正确） ──
  const pluginLock = useRef(false);
  const handleSavePlugin = async (pluginId: string, role: string, savingKey: "shared" | "cover") => {
    if (!token || !canManagePlugins || pluginLock.current) return;
    pluginLock.current = true;
    setPluginSaving(savingKey);
    try {
      const res = await fetch("/api/admin/plugins", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ id: pluginId, is_active: true, role }),
      });
      if (res.ok) {
        const snapshot = await loadPlugins();
        const active = snapshot?.[savingKey].filter(plugin => plugin.is_active);
        if (active?.length !== 1 || active[0].id !== pluginId) {
          alert("插件切换结果未确认，请刷新核对当前生效的插件，勿重复提交。");
        }
      } else {
        const data = await res.json();
        alert(data.error || "保存失败");
      }
    } catch {
      alert("网络错误");
    } finally {
      pluginLock.current = false;
      setPluginSaving(null);
    }
  };

  // ── 加载文案提取单价 ──
  useEffect(() => {
    if (!token || !canManagePlugins || !canManagePaymentSettings) {
      setExtractPrice("");
      setExtractBaseline("");
      return;
    }
    const controller = new AbortController();
    const loadExtractPrice = async () => {
      try {
        const res = await fetch("/api/settings/admin?scope=payment", { headers: authHeaders, signal: controller.signal, cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (controller.signal.aborted || !data?.settings) return;
          const current = String(data.settings.extract_price_per_use ?? "0.02");
          setExtractPrice(current);
          setExtractBaseline(current);
        }
      } catch { /* ignore */ }
    };
    void loadExtractPrice();
    return () => controller.abort();
  }, [authHeaders, token, canManagePaymentSettings, canManagePlugins]);

  const available = models.filter(m => m.is_active && !m.is_hidden && !m.setup_issue && !m.dedicated_config);
  const awaitingSetup = canManageModels ? models.filter(m => !m.is_active || m.is_hidden || m.setup_issue) : [];
  const dedicatedModels = canManageModels ? models.filter(m => m.dedicated_config) : [];
  const otherModels = dedicated ? dedicatedModels : awaitingSetup;
  const typeModels = available.filter((model) => model.model_type === activeType).sort((a, b) =>
    (a.sort_order || 0) - (b.sort_order || 0) || String(a.id).localeCompare(String(b.id)));
  const query = showOrderView && canManageModels ? "" : searchQuery.trim().toLowerCase();
  const searchResults = typeModels.filter((m) => {
    if (!query) return true;
    const connection = canManageModels ? catalogIdentity(m) : null;
    const haystack = (canManageModels
      ? [m.name, m.model_name, m.provider, connection?.display, connection?.groupLabel, connection?.label, connection?.provider, connection?.host, connection?.group, modelCatalogChannel(m).label]
      : [m.name, m.display_name, m.description, m.category])
      .map((value) => String(value || "").toLowerCase())
      .join(" ");
    return haystack.includes(query);
  });

  // ── extract 类型无模型列表，单独处理 ──
  const isExtractTab = canManagePlugins && activeType === "extract";
  const groupedView = canManageModels && !isExtractTab && !showOrderView;
  const canReorderModels = canManageModels && !isExtractTab && showOrderView && !query && !candidateSaving && !candidateUncertain && !loading;
  const channelGroups = new Map<string, ReturnType<typeof modelCatalogChannel> & { models: UnifiedModel[] }>();
  if (groupedView) {
    for (const model of typeModels) {
      const channel = modelCatalogChannel(model);
      const group = channelGroups.get(channel.id);
      if (group) group.models.push(model);
      else channelGroups.set(channel.id, { ...channel, models: [model] });
    }
  }
  const previousChannel = emptyChannel[activeType];
  if (groupedView && previousChannel && channelByType[activeType] === previousChannel.id && !channelGroups.has(previousChannel.id)) {
    channelGroups.set(previousChannel.id, { ...previousChannel, models: [] });
  }
  const channels = [...channelGroups.values()].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label, "zh-CN"));
  const savedChannel = channelByType[activeType];
  const selectedChannel = savedChannel && channelGroups.has(savedChannel) ? savedChannel : "all";
  const reviewAvailable = groupedView;
  const checks = new Map(credentialHealth?.credentials.map(item => [item.kind + ":" + item.modelId, item]));
  const inChannel = groupedView ? searchResults.filter(m =>
    selectedChannel === "all" || modelCatalogChannel(m).id === selectedChannel) : searchResults;
  const scoped = groupedView ? inChannel.filter(m => inScope(m, scope, checks.get(deploymentKey(m)))) : searchResults;
  const forReview = reviewAvailable ? scoped.filter(m => pricingIssue(m)) : [];
  // Counts ignore their own toggle, never the other filters. Sorting always uses the complete type.
  const pendingChecks = groupedView ? inChannel.filter(m =>
    inScope(m, { ...scope, check: false }, checks.get(deploymentKey(m))) &&
    (!reviewOnly || pricingIssue(m)) && needsCheck(m, checks.get(deploymentKey(m)))).length : 0;
  const filteredModels = reviewAvailable && reviewOnly ? forReview : scoped;
  const matchingModels = new Set(filteredModels.map((model) => model.id));
  const displayedGroups = channels
    .filter((group) => selectedChannel === "all" || group.id === selectedChannel)
    .map((group) => ({ ...group, models: group.models.filter((model) => matchingModels.has(model.id)) }))
    .filter((group) => group.models.length > 0);
  const hasVisibleModels = groupedView ? displayedGroups.length > 0 : filteredModels.length > 0;
  const visibleModelTypes = (Object.keys(MODEL_TYPE_CONFIG) as ModelType[])
    .filter((type) => type !== "extract" || canManagePlugins);

  useEffect(() => {
    if (!canManagePlugins && activeType === "extract") setActiveType("video");
  }, [activeType, canManagePlugins]);

  // ── 按类型计数 ──
  const typeCounts: Record<string, number> = {};
  available.forEach((m) => {
    const mt = String(m.model_type || "unknown");
    typeCounts[mt] = (typeCounts[mt] || 0) + 1;
  });
  // extract 类型显示 "1"（代表有配置）
  if (canManagePlugins) typeCounts.extract = 1;

  // ── 添加模型 ──
  const handleAdd = (type: ModelType) => {
    if (!canManageModels || candidateWriteLock.current || candidateUncertain) return;
    setModelSaveError("");
    setModelDraft(null);
    setEditingModel(null);
    setDialogModelType(type);
    setShowDialog(true);
  };

  // ── 一句话只解析非敏感信息，完整配置仍经详细表单确认 ──
  const handleQuickAdd = async () => {
    if (!canManageModels || !quickAddText.trim() || quickAddBusy || candidateWriteLock.current || candidateUncertain) return;
    setQuickAddBusy(true); setQuickAddMsg("");
    try {
      const response = await fetch("/api/admin/video-models/quick-add", {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ text: quickAddText }),
      });
      const data = await response.json();
      if (data.requiresDetails === true && data.code === "DETAIL_CONFIGURATION_REQUIRED" && data.parsed?.base && data.parsed?.model) {
        setEditingModel(null);
        setDialogModelType("video");
        setModelDraft({ model_type: "video", name: String(data.parsed.model), model_name: String(data.parsed.model),
          api_endpoint: `${String(data.parsed.base).replace(/\/+$/u, "")}/v1`,
          cost_per_use: typeof data.parsed.price === "number" && Number.isFinite(data.parsed.price) ? data.parsed.price : "" });
        setModelSaveError("");
        setShowDialog(true);
        setPasteOpen(false);
        setQuickAddText("");
        setQuickAddMsg("");
        return;
      }
      throw new Error(data.error || data.message || "未能识别，请检查地址和模型名称。");
    } catch (cause) {
      setQuickAddMsg(cause instanceof Error ? cause.message : "未能识别，请手动填写模型信息。");
    } finally {
      setQuickAddBusy(false);
    }
  };

  // ── 编辑模型 ──
  const handleEdit = (model: UnifiedModel) => {
    if (!canManageModels || candidateWriteLock.current || candidateUncertain) return;
    setModelSaveError("");
    setModelDraft(null);
    setEditingModel(model);
    setDialogModelType(String(model.model_type) as ModelType);
    setShowDialog(true);
  };

  // ── 拖拽排序：只改页面草稿，等待管理员显式保存 ──
  const handleDragReorder = useCallback((draggedId: string, targetId: string, position: "before" | "after") => {
    if (!canReorderModels) return;
    if (pendingOrderType && pendingOrderType !== activeType) {
      alert(`请先保存或放弃${MODEL_TYPE_CONFIG[pendingOrderType].label}的排序，再调整其他类型`);
      return;
    }
    const idx = filteredModels.findIndex((m) => String(m.id) === draggedId);
    if (idx === -1) return;
    const draggedItem = filteredModels[idx];
    const reordered = filteredModels.filter((m) => String(m.id) !== draggedId);
    const targetIdx = reordered.findIndex((m) => String(m.id) === targetId);
    if (targetIdx === -1) return;
    const insertIdx = position === "before" ? targetIdx : targetIdx + 1;
    reordered.splice(insertIdx, 0, draggedItem);

    // 按10递增分配新的 sort_order
    const orders = reordered.map((m, i) => ({ id: String(m.id), sort_order: (i + 1) * 10 }));

    setModels((prev) => prev.map((m) => {
      const order = m.model_type === activeType ? orders.find((o) => o.id === String(m.id)) : undefined;
      return order ? { ...m, sort_order: order.sort_order } : m;
    }));
    setPendingOrderType(activeType);
    setPendingOrders(orders);
    setOrderSaveState("dirty");
  }, [activeType, canReorderModels, filteredModels, pendingOrderType]);

  const discardPendingOrder = useCallback(async () => {
    if (orderSaveState === "saving") return;
    setPendingOrderType(null);
    setPendingOrders([]);
    setOrderSaveState("idle");
    await loadModels();
  }, [loadModels, orderSaveState]);

  const savePendingOrder = useCallback(async () => {
    if (!canManageModels || orderSaveState === "saving" || !pendingOrderType || pendingOrders.length === 0 || candidateWriteLock.current || candidateUncertain) return;
    candidateWriteLock.current = true;
    setCandidateSaving(true);
    setOrderSaveState("saving");
    let stagedReleaseId = "";
    let publishAttempted = false;
    let lastStatus: number | undefined;
    try {
      const requestJson = async (pathname: string, init: RequestInit = {}) => {
        lastStatus = undefined;
        const response = await fetch(pathname, {
          ...init,
          headers: { "Content-Type": "application/json", ...authHeaders, ...(init.headers || {}) },
          cache: "no-store",
        });
        lastStatus = response.status;
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `请求失败 (${response.status})`);
        return body;
      };
      const staged = await requestJson("/api/admin/models", {
        method: "PATCH",
        body: JSON.stringify({ model_type: pendingOrderType, orders: pendingOrders }),
      });
      const receipt = readModelCandidateReceipt(staged);
      const releaseId = receipt.id;
      stagedReleaseId = releaseId;
      setFocusReleaseId(releaseId);
      setModelPoolReleaseRefreshKey(value => value + 1);
      const checked = await requestJson("/api/admin/model-pool-releases", {
        method: "POST",
        body: JSON.stringify({ action: "validate", releaseId }),
      });
      if (checked.release?.id !== releaseId || checked.release.status !== "validated") {
        throw new Error("排序候选尚未通过校验，请到版本管理核对。");
      }
      const preview = await requestJson(`/api/admin/model-pool-releases?previewReleaseId=${encodeURIComponent(releaseId)}`);
      const previewSha256 = String(preview.preview?.previewSha256 || "");
      if (!/^[a-f0-9]{64}$/u.test(previewSha256)) throw new Error("排序差异预览指纹无效");
      const candidate = preview.preview?.candidate;
      if (candidate?.releaseId !== releaseId || !/^[a-f0-9]{64}$/u.test(candidate.snapshotSha256)
          || candidate.snapshotSha256 !== checked.release.snapshot_sha256) throw new Error("排序预览与已校验候选不一致");
      publishAttempted = true;
      const published = await requestJson("/api/admin/model-pool-releases", {
        method: "POST",
        body: JSON.stringify({ action: "publish", releaseId, previewSha256 }),
      });
      if (published.release?.id !== releaseId || published.release.status !== "published"
          || published.release.is_current !== true || published.release.snapshot_sha256 !== candidate.snapshotSha256) {
        throw new Error("排序发布回执与预览不一致");
      }
      const readback = await requestJson("/api/admin/models");
      if (readback.access?.mode !== "manage" || !Array.isArray(readback.models)) throw new Error("请重新验证管理身份后核对顺序");
      const modelById = new Map((readback.models as UnifiedModel[]).filter(m => m.model_type === pendingOrderType).map((model) => [String(model.id), model]));
      const mismatch = pendingOrders.find((order) => Number(modelById.get(order.id)?.sort_order) !== order.sort_order);
      if (mismatch) throw new Error("排序发布后的数据库读回不一致");
      setModels((((readback.models || []) as UnifiedModel[]).map(withoutModelSecret)));
      setPendingOrderType(null);
      setPendingOrders([]);
      setModelPoolReleaseRefreshKey((value) => value + 1);
      setOrderSaveState("saved");
      setCandidateNotice(null);
      onModelsChange?.();
      setTimeout(() => setOrderSaveState(current => current === "saved" ? "idle" : current), 3000);
    } catch (cause) {
      setPendingOrderType(null);
      setPendingOrders([]);
      const refreshed = await loadModels();
      setOrderSaveState("failed");
      const unknown = publishAttempted || modelCandidateRequestUncertain(lastStatus)
        || (!stagedReleaseId && lastStatus != null && lastStatus >= 200 && lastStatus < 300);
      setCandidateUncertain(unknown);
      setModelPoolReleaseRefreshKey(value => value + 1);
      const message = !refreshed ? "排序结果待核对，当前顺序读取失败，请重读目录并核对版本，勿重复保存。"
        : unknown ? "排序发布结果待确认。已重新读取当前顺序，请核对版本列表和本次候选，勿重复保存。"
        : `排序候选流程未完成：${cause instanceof Error ? cause.message : "操作未通过"}；当前顺序已重新读取。`;
      setCandidateNotice({ kind: unknown ? "unknown" : stagedReleaseId ? "staged" : "rejected", message,
        ...(stagedReleaseId ? { receipt: { id: stagedReleaseId, version: null } } : {}) });
    } finally {
      candidateWriteLock.current = false;
      setCandidateSaving(false);
    }
  }, [authHeaders, canManageModels, candidateUncertain, loadModels, onModelsChange, orderSaveState, pendingOrderType, pendingOrders]);

  // ── 保存模型 ──
  const handleSave = async (formData: Record<string, unknown>) => {
    if (!token || !canManageModels || candidateWriteLock.current || candidateUncertain) return;
    const isEdit = !!formData.id;

    if (!isEdit && formData.model_type === "text") {
      const warnings = textRateWarnings(formData);
      if (warnings.length && !confirm(warnings.join("\n") + "\n\n仍要保存此候选配置吗？")) return;
    }
    // 编辑时检查计费字段变更，需二次确认
    if (isEdit && editingModel) {
      const { changed, details } = checkBillingChange(formData, editingModel);
      if (changed) {
        const confirmed = confirm(
          `⚠️ 计费规则变更确认\n\n` +
          `以下配置发生变化。对话成本单位为元／百万 Token。\n\n` +
          details.map(d => `• ${d}`).join("\n") +
          `\n\n先保存候选，核对并发布后才影响新任务，已结算记录不变。\n确定保存候选？`
        );
        if (!confirmed) return;
      }
    }

    candidateWriteLock.current = true;
    setCandidateSaving(true);
    setModelSaveError("");
    let responseStatus: number | undefined;
    let responseCode = "";
    let savedReceipt: ReturnType<typeof readModelCandidateReceipt> | null = null;
    try {
      // The API deliberately returns 202 while a model is staged in the
      // candidate pool. Read the body in both success and error cases so the
      // operator sees the release id instead of assuming the model vanished.
      const res = await fetch("/api/admin/models", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json", ...authHeaders,
          "Idempotency-Key": (saveAttempt.current = modelMutationAttempt(saveAttempt.current, isEdit ? "PUT" : "POST", formData)).id },
        body: JSON.stringify(formData),
      });
      const data = await res.json().catch(() => ({})) as {
        error?: string;
        code?: string;
        staged?: boolean;
        published?: boolean;
        result?: { release?: { id?: string; release_version?: string } };
      };
      responseStatus = res.status;
      responseCode = data.code || "";
      if (!res.ok) {
        throw new Error(`${data.error || "模型候选未保存"}（HTTP ${res.status}）`);
      }
      const receipt = readModelCandidateReceipt(data);
      savedReceipt = receipt;
      saveAttempt.current = null;
      setFocusReleaseId(receipt.id);
      setCandidateNotice({ kind: "staged", receipt, message: modelCandidateSaveMessage(receipt, "模型已保存，发布后生效。") });
      setShowDialog(false);
      setEditingModel(null);
      setModelPoolReleaseRefreshKey((value) => value + 1);
      if (!await loadModels()) {
        setCandidateNotice({ kind: "staged", receipt, message: modelCandidateSaveMessage(receipt, "候选已保存，当前目录未能刷新。请重读目录，无需重新保存。") });
        return;
      }
      onModelsChange?.();
    } catch (error) {
      if (savedReceipt) {
        setCandidateNotice({ kind: "staged", receipt: savedReceipt, message: modelCandidateSaveMessage(savedReceipt, "候选已保存，目录刷新暂未完成。请刷新版本列表核对本次候选，无需重新提交。") });
        return;
      }
      const unknown = modelCandidateRequestUncertain(responseStatus, responseCode) || (responseStatus != null && responseStatus >= 200 && responseStatus < 300);
      const message = unknown ? "保存结果待确认。请关闭编辑窗口后刷新候选列表核对，避免重复创建；本次不会自动重试。"
        : error instanceof Error ? error.message : "模型候选未保存，请检查填写内容。";
      setCandidateUncertain(unknown);
      setModelSaveError(message);
      setCandidateNotice({ kind: unknown ? "unknown" : "rejected", message });
    } finally {
      candidateWriteLock.current = false;
      setCandidateSaving(false);
    }
  };

  // ── 删除模型 ──
  const handleDelete = async (model: UnifiedModel) => {
    if (!canManageModels || candidateWriteLock.current || candidateUncertain || pendingOrders.length) return;
    const id = String(model.id);
    const type = model.model_type;
    const name = normalizeDisplayText(model.name || model.display_name, "未命名模型");
    if (!confirm(`永久删除「${name}」？\n模型池及工作台将移除此配置，无法撤销。已生成的作品、任务与账单保留。`)) return;
    candidateWriteLock.current = true;
    setCandidateSaving(true);
    setRemoving(type + ":" + id);
    setRemoval(null);
    try {
      await removeModelRow({ id, type, name, updatedAt: String(model.updated_at || ""), authHeaders,
        notice: setRemoval,
        commit: () => {
          // A catalogue read started before this receipt must never put the row back.
          modelRead.current += 1;
          setLoading(false);
          setEmptyChannel(current => ({ ...current, [type]: modelCatalogChannel(model) }));
          setModels(current => current.filter(row => row.model_type !== type || String(row.id) !== id));
          if (focusedModel?.model_type === type && String(focusedModel.id) === id) setDeploymentRemoved(true);
          setModelPoolReleaseRefreshKey(value => value + 1);
        },
      });
    } finally {
      candidateWriteLock.current = false;
      setCandidateSaving(false);
      setRemoving(null);
    }
  };

  // ── 保存文案提取单价 ──
  const handleSaveExtractPrice = async () => {
    if (!token || !canManagePlugins || !canManagePaymentSettings || !extractBaseline || extractPriceSaving) return;
    const price = Number(extractPrice);
    if (!extractPrice.trim() || !Number.isFinite(price) || price < 0) {
      alert("请输入有效的单价（不能为负数）");
      return;
    }
    setExtractPriceSaving(true);
    try {
      const res = await fetch("/api/settings/admin?scope=payment", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ extract_price_per_use: String(price) }),
      });
      const receipt = await res.json().catch(() => null);
      if (!res.ok || receipt?.success !== true || receipt.verification !== "database-readback"
          || !Array.isArray(receipt.verifiedKeys) || !receipt.verifiedKeys.includes("extract_price_per_use")) {
        alert("单价保存结果未确认，请刷新核对。");
        return;
      }
      setExtractPrice(String(price));
      setExtractBaseline(String(price));
      alert("文案提取单价已保存并核对。");
    } catch {
      alert("网络错误");
    } finally {
      setExtractPriceSaving(false);
    }
  };
  const checkVideoConnection = async (modelId: string) => {
    if (!canManageModels) return;
    setTestingModelId(modelId);
    try {
      const res = await fetch("/api/admin/video-test", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ modelId }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        alert("连接检查通过（未生成视频）。" + (data.message || "") + (data.latency ? " (" + data.latency + "ms)" : ""));
      } else {
        alert("连接检查未通过（未生成视频）：" + (data.message || "未知错误") + (data.details ? "\n详情：" + data.details : ""));
      }
    } catch {
      alert("连接检查请求失败");
    } finally {
      setTestingModelId(null);
    }
  };

  // ── 渲染模型卡片 ──
  const renderModelCard = (m: UnifiedModel) => {
    const mt = String(m.model_type || "") as ModelType;
    const modelId = String(m.id);

    // 维护备注属于历史记录，不能据此推断当前可用性或余额。
    const isDraggedOver = dragOverModelId === modelId;
    const isDragging = draggedModelId === modelId;

    return (
      <div
        key={modelId}
        data-model-card
        data-model-kind={mt}
        tabIndex={-1}
        data-model-id={canManageModels ? modelId : undefined}
        draggable={canReorderModels}
        onDragStart={(e) => {
          if (!canReorderModels) {
            e.preventDefault();
            return;
          }
          setDraggedModelId(modelId);
          e.dataTransfer.effectAllowed = "move";
          const card = e.currentTarget.closest("[data-model-card]") as HTMLElement | null;
          if (card) e.dataTransfer.setDragImage(card, 20, card.offsetHeight / 2);
        }}
        onDragEnd={() => {
          setDraggedModelId(null);
          setDragOverModelId(null);
          setDragOverPosition("before");
        }}
        role={groupedView ? "row" : undefined}
        className={groupedView ? styles.row : styles.simpleRow}
        data-dragging={isDragging || undefined}
        data-drop={isDraggedOver ? dragOverPosition : undefined}
        onDragOver={(e) => {
          if (!canReorderModels) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          if (draggedModelId === modelId) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const midY = rect.top + rect.height / 2;
          setDragOverModelId(modelId);
          setDragOverPosition(e.clientY < midY ? "before" : "after");
        }}
        onDragLeave={() => {
          if (dragOverModelId === modelId) {
            setDragOverModelId(null);
            setDragOverPosition("before");
          }
        }}
        onDrop={(e) => {
          if (!canReorderModels) return;
          e.preventDefault();
          if (draggedModelId && draggedModelId !== modelId) {
            handleDragReorder(draggedModelId, modelId, dragOverPosition);
          }
          setDraggedModelId(null);
          setDragOverModelId(null);
          setDragOverPosition("before");
        }}
      >
        {/* 排序控制：拖拽手柄 + 序号输入 + 置顶 + 上下移动按钮 */}
        {canReorderModels && <div className="flex items-center gap-0.5 shrink-0 rounded-md border border-[var(--border)] px-1 py-0.5 select-none">
          {/* 置顶按钮 */}
          <button
            onClick={() => {
              const idx = filteredModels.findIndex((fm) => String(fm.id) === modelId);
              if (idx > 0) handleDragReorder(modelId, String(filteredModels[0].id), "before");
            }}
            disabled={filteredModels.findIndex((fm) => String(fm.id) === modelId) === 0}
            className="p-1 rounded-md hover:bg-[var(--primary)]/15 text-[var(--muted-foreground)] hover:text-[var(--primary)] disabled:opacity-20 disabled:cursor-not-allowed transition-colors border border-transparent hover:border-[var(--primary)]/30"
            title="置顶（调整后请保存排序）"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5" /><path d="M5 12l7-7 7 7" /></svg>
          </button>
          {/* 序号显示/输入：填写 1、2、3… 后回车或点保存生效 */}
          <input
            type="number"
            min={1}
            max={999}
            defaultValue={filteredModels.findIndex((fm) => String(fm.id) === modelId) + 1}
            key={`order-${modelId}-${m.sort_order}`}
            className="w-10 text-center text-xs rounded border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] py-0.5 focus:border-[var(--primary)] focus:outline-none"
            title="输入序号（第几位）后回车调整，再点击保存排序"
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              const input = e.currentTarget;
              const target = Math.min(Math.max(1, Math.round(Number(input.value) || 1)), filteredModels.length);
              const currentIdx = filteredModels.findIndex((fm) => String(fm.id) === modelId);
              if (currentIdx === -1 || target - 1 === currentIdx) return;
              const anchor = filteredModels[target - 1];
              handleDragReorder(modelId, String(anchor.id), target - 1 < currentIdx ? "before" : "after");
            }}
            onBlur={(e) => { e.currentTarget.value = String(filteredModels.findIndex((fm) => String(fm.id) === modelId) + 1); }}
          />
          {/* 拖拽手柄 */}
          <div
            className="cursor-grab active:cursor-grabbing text-[var(--muted-foreground)] hover:text-[var(--primary)] transition-colors p-1.5 rounded-md hover:bg-[var(--primary)]/15 border border-transparent hover:border-[var(--primary)]/30"
            title="拖拽排序"
          >
            <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor">
              <circle cx="4" cy="2.5" r="1.8" /><circle cx="12" cy="2.5" r="1.8" />
              <circle cx="4" cy="8" r="1.8" /><circle cx="12" cy="8" r="1.8" />
              <circle cx="4" cy="13.5" r="1.8" /><circle cx="12" cy="13.5" r="1.8" />
            </svg>
          </div>
          {/* 上移/下移按钮 */}
          <div className="flex flex-col gap-0.5">
            <button
              onClick={() => {
                const idx = filteredModels.findIndex((fm) => String(fm.id) === modelId);
                if (idx > 0) handleDragReorder(modelId, String(filteredModels[idx - 1].id), "before");
              }}
              disabled={filteredModels.findIndex((fm) => String(fm.id) === modelId) === 0}
              className="p-1 rounded-md hover:bg-[var(--primary)]/15 text-[var(--muted-foreground)] hover:text-[var(--primary)] disabled:opacity-20 disabled:cursor-not-allowed transition-colors border border-transparent hover:border-[var(--primary)]/30"
              title="上移"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 15l-6-6-6 6" /></svg>
            </button>
            <button
              onClick={() => {
                const idx = filteredModels.findIndex((fm) => String(fm.id) === modelId);
                if (idx < filteredModels.length - 1) handleDragReorder(modelId, String(filteredModels[idx + 1].id), "after");
              }}
              disabled={filteredModels.findIndex((fm) => String(fm.id) === modelId) === filteredModels.length - 1}
              className="p-1 rounded-md hover:bg-[var(--primary)]/15 text-[var(--muted-foreground)] hover:text-[var(--primary)] disabled:opacity-20 disabled:cursor-not-allowed transition-colors border border-transparent hover:border-[var(--primary)]/30"
              title="下移"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
            </button>
          </div>
        </div>}
        <ModelCatalogRow
          model={m} managed={canManageModels} sorting={canReorderModels}
          check={canManageModels ? checks.get(deploymentKey(m)) : undefined}
          checking={testingModelId === modelId} editingLocked={candidateSaving || candidateUncertain || !!pendingOrderType}
          removing={removing === mt + ":" + modelId} ordering={pendingOrders.length > 0}
          onCheck={() => void checkVideoConnection(modelId)} onEdit={() => handleEdit(m)}
          onDelete={() => void handleDelete(m)}
        />
      </div>

    );
  };

  const focusCredential = canManageModels && focusConfigurationId
    ? credentialHealth?.credentials.find(item => item.credentialId === focusConfigurationId)
    : undefined;
  const focusedModel = focusCredential && models.find(model =>
    String(model.id) === focusCredential.modelId &&
    model.model_type === (focusCredential.kind === "image" ? "drawing" : focusCredential.kind));

  const tc = MODEL_TYPE_CONFIG[activeType];
  return (
    <div className={styles.catalog} data-model-pool style={{ overflowAnchor: "none" }}>
      {canManageModels && removal && (
        <div role={removal.error ? "alert" : "status"} className="fixed bottom-6 left-1/2 z-50 flex max-w-[36rem] -translate-x-1/2 items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-sm shadow-lg">
          <span className={removal.error ? "text-red-700" : "text-[var(--foreground)]"}>{removal.message}</span>
          <button type="button" aria-label="关闭提示" className="shrink-0 px-1 text-lg" onClick={() => setRemoval(null)}>×</button>
        </div>
      )}
      <div className={styles.toolbar}>
        <h3>模型资源池</h3>
        <div className={styles.tools}>
          {!voicePoolActive && onConfigureWorkspace && <button type="button" className={styles.link} onClick={onConfigureWorkspace}>工作台分配 <ArrowUpRight /></button>}
          {onUnlock && <button type="button" className={styles.primary} onClick={onUnlock} title="验证后可添加模型、修改价格和管理凭据">验证管理身份</button>}
          {!voicePoolActive && isExtractTab && canManagePlugins && <a className={styles.primary} href="/admin?tab=workspace-models&project=tools">添加与管理插件</a>}
          {!voicePoolActive && !isExtractTab && canManageModels && <>
            <button type="button" aria-label="批量导入与导出" onClick={() => setShowExchange(true)} disabled={candidateSaving || candidateUncertain || pendingOrders.length > 0}><ArrowUpDown />导入导出</button>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label="更多管理操作" ref={versionsTrigger} disabled={candidateSaving || !!pendingOrderType}><Ellipsis /></button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className={styles.menu} onCloseAutoFocus={event => {
                if (versionsOpen || pasteOpen || recoveryOpen) event.preventDefault();
              }}>
                <DropdownMenuItem onSelect={() => setVersionsOpen(true)}>版本管理</DropdownMenuItem>
                {awaitingSetup.length > 0 && <DropdownMenuItem onSelect={() => { setDedicated(false); setRecoveryOpen(true); }}
                  disabled={candidateUncertain || pendingOrders.length > 0}>待接入（{awaitingSetup.length}）</DropdownMenuItem>}
                {dedicatedModels.length > 0 && <DropdownMenuItem onSelect={() => { setDedicated(true); setRecoveryOpen(true); }}
                  disabled={candidateUncertain || pendingOrders.length > 0}>专用配置（{dedicatedModels.length}）</DropdownMenuItem>}
                {activeType === "video" && <DropdownMenuItem onSelect={() => setPasteOpen(true)} disabled={candidateUncertain}>粘贴配置</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
            <button type="button" className={styles.primary} onClick={() => handleAdd(activeType)} disabled={candidateSaving || candidateUncertain || loading || catalogError || !!pendingOrderType}>
              <Plus />添加{tc.label}
            </button>
          </>}
        </div>
      </div>

      {!voicePoolActive && <>
      {canManageModels && focusConfigurationId && !deploymentRemoved && (
        <section aria-label="模型部署配置" className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 text-sm">
          <h4 className="font-semibold">模型部署配置</h4>
          <p className="mt-1 break-all font-mono text-xs text-[var(--muted-foreground)]">{focusConfigurationId}</p>
          {focusedModel ? (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="break-words font-semibold">{focusedModel.name || focusedModel.display_name}</p>
                <p className="break-all text-xs text-[var(--muted-foreground)]">{focusedModel.model_name}</p>
              </div>
              <button type="button" disabled={candidateSaving || candidateUncertain} onClick={() => handleEdit(focusedModel)}
                className="font-semibold text-[var(--primary)] underline disabled:opacity-50">编辑此部署</button>
            </div>
          ) : <p className="mt-2">{loading ? "正在查找配置…" : credentialHealthError || "当前模型池中找不到此部署。请刷新模型列表后重新打开。"}</p>}
        </section>
      )}

      {canManageModels && !isExtractTab && <ModelCandidateNotice
        state={candidateNotice}
        onReview={() => {
          setFocusReleaseId(candidateNotice?.receipt?.id || null);
          setModelPoolReleaseRefreshKey(value => value + 1);
          setVersionsOpen(true);
        }}
        onAcknowledge={() => {
          if (!confirm("请先核对模型池版本列表。确认已经查清本次保存结果后，才继续编辑；这不会自动重发原请求。")) return;
          setCandidateUncertain(false);
          setModelSaveError("");
          setCandidateNotice(null);
        }}
      />}

      {token && canManageModels && recoveryOpen && (
        <Dialog open onOpenChange={setRecoveryOpen}>
          <DialogContent className={styles.recovery} onCloseAutoFocus={event => {
            event.preventDefault();
            if (!showDialog) versionsTrigger.current?.focus({ preventScroll: true });
          }}>
            <DialogTitle>{dedicated ? "专用配置" : "待接入"}</DialogTitle>
            <DialogDescription>{dedicated ? "供专用功能调用，不列入对话选择器。" : "修复后提交，在版本管理中确认发布。"}</DialogDescription>
            {otherModels.map(m => {
              const info = catalogIdentity(m);
              const restoring = !m.is_active || m.is_hidden || (m.model_type === "text" && m.user_access === "hidden");
              return <div key={m.model_type + ":" + m.id} className={styles.recoveryRow}>
                <ModelBadge catalog name={info.display} avatarUrl={m.icon_url} identity={[m.model_name]} />
                <div><strong>{info.display}</strong>
                  <p>{modelCatalogChannel(m).label} · {info.groupLabel} · {m.model_name}</p>
                  {m.setup_issue && <p>{m.setup_issue}</p>}
                </div>
                <button type="button" onClick={() => { setRecoveryOpen(false); handleEdit(m); }}
                  disabled={candidateSaving || candidateUncertain}>{restoring ? "修复并启用" : "编辑"}</button>
                <button type="button" className={styles.deleteAction} disabled={!!removing || candidateSaving || candidateUncertain}
                  onClick={() => void handleDelete(m)}>删除</button>
              </div>;
            })}
            {removal && <p role={removal.error ? "alert" : "status"}>{removal.message}</p>}
            {!otherModels.length && <p>暂无配置</p>}
          </DialogContent>
        </Dialog>
      )}
      {token && canManageModels && versionsOpen && (
        <Dialog open onOpenChange={setVersionsOpen}>
          <DialogContent className="max-h-[85dvh] overflow-y-auto overscroll-contain sm:max-w-4xl"
            onCloseAutoFocus={event => { event.preventDefault(); versionsTrigger.current?.focus({ preventScroll: true }); }}>
            <DialogTitle>版本管理</DialogTitle>
            <DialogDescription className="sr-only">查看模型变更，发布或撤回待处理的版本。</DialogDescription>
            <PlatformConfigurationReleasePanel token={token} kind="model-pool" inDialog
              refreshKey={modelPoolReleaseRefreshKey} focusReleaseId={focusReleaseId}
              onPublished={async id => {
                setCandidateNotice(null);
                const verified = await loadModels(id);
                onModelsChange?.();
                return verified;
              }} />
          </DialogContent>
        </Dialog>
      )}
      {canManageModels && activeType === "video" && pasteOpen && (
        <Dialog open onOpenChange={open => { if (!quickAddBusy) { setPasteOpen(open); setQuickAddMsg(""); setQuickAddText(""); } }}>
          <DialogContent className="sm:max-w-xl" data-testid="secure-video-quick-add"
            onCloseAutoFocus={event => { event.preventDefault(); if (!showDialog) versionsTrigger.current?.focus({ preventScroll: true }); }}>
            <DialogTitle>粘贴视频模型配置</DialogTitle>
            <DialogDescription>依次粘贴渠道地址、模型名称和售价。密钥在下一步填写。</DialogDescription>
            <form className="grid gap-4" onSubmit={event => { event.preventDefault(); void handleQuickAdd(); }}>
              <input value={quickAddText} onChange={e => setQuickAddText(e.target.value)} autoComplete="off"
                placeholder="https://example.com/v1  model-name  售价1.2" aria-label="视频模型配置"
                className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-sm" />
              {quickAddMsg && <p role="alert" className="text-sm text-red-700">{quickAddMsg}</p>}
              <button type="submit" disabled={quickAddBusy || !quickAddText.trim() || candidateSaving || candidateUncertain}
                className="justify-self-end rounded-lg bg-[var(--primary)] px-5 py-2 text-sm font-semibold text-white disabled:opacity-50">{quickAddBusy ? "识别中…" : "下一步"}</button>
            </form>
          </DialogContent>
        </Dialog>
      )}

      </>}
      <div className={styles.filterLine}>
        <div className={styles.segment} role="group" aria-label="模型类型">
          {visibleModelTypes.map(type => {
            const { Icon, label } = MODEL_TYPE_CONFIG[type];
            return <button type="button" key={type} aria-pressed={!voicePoolActive && activeType === type} data-model-type-filter={type}
              onClick={() => {
                if (pendingOrderType && pendingOrderType !== type) {
                  alert(`请先保存或放弃${MODEL_TYPE_CONFIG[pendingOrderType].label}的排序`);
                  return;
                }
                if (voicePoolActive) onVoicePoolChange(false);
                if (activeType !== type) { setScope(defaultScope); setReviewOnly(false); }
                setActiveType(type);
              }}>
              <Icon aria-hidden />{label}<span>{typeCounts[type] || 0}</span>
            </button>;
          })}
          <button type="button" aria-pressed={voicePoolActive} data-model-type-filter="voice"
            disabled={candidateSaving} onClick={() => {
              if (pendingOrderType) {
                alert(`请先保存或放弃${MODEL_TYPE_CONFIG[pendingOrderType].label}的排序`);
                return;
              }
              if (!voicePoolActive) onVoicePoolChange(true);
            }}><AudioLines aria-hidden />语音模型</button>
        </div>
        {!voicePoolActive && !isExtractTab && !(showOrderView && canManageModels) && (
          <div className={styles.search}>
            <Search aria-hidden />
            <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} aria-label="搜索模型"
              placeholder={canManageModels ? "搜索模型、渠道或分组" : "搜索模型"} />
            {searchQuery && <button type="button" aria-label="清空搜索" onClick={e => {
              e.currentTarget.parentElement?.querySelector("input")?.focus({ preventScroll: true });
              setSearchQuery("");
            }}><X aria-hidden /></button>}
          </div>
        )}
      </div>

      {voicePoolActive ? (canManageModels ? voicePanel : (
        <p role="status" className="rounded-xl border border-[var(--border)] p-5 text-sm text-[var(--muted-foreground)]">
          验证管理身份后，可查看语音模型的成本、售价和调价记录。
        </p>
      )) : <>
      {canManageModels && !isExtractTab && !loading && typeModels.length > 0 && (
        <div className={styles.channels}>
          {groupedView ? (
            <div role="group" aria-label="按渠道筛选" className={styles.channelList}>
              {[{ id: "all", label: "全部渠道", name: "", count: typeModels.length },
                ...channels.map(group => ({ ...group, count: group.models.length }))].map(choice => (
                <button type="button" key={choice.id} data-model-channel-filter={choice.id}
                  aria-pressed={selectedChannel === choice.id} title={choice.name || undefined}
                  onClick={() => setChannelByType(current => ({ ...current, [activeType]: choice.id }))}>
                  {choice.label}<span>{choice.count}</span>
                </button>
              ))}
            </div>
          ) : <span>全部{tc.label} · {typeModels.length} 个</span>}
          <div className={styles.viewControls}>
            {reviewAvailable && <button type="button" data-rate-review="" aria-pressed={reviewOnly}
              title="查看价差为负、售价等于非零成本、输出成本为零或价格未配齐的模型"
              onClick={() => setReviewOnly(current => !current)}>
              待核价 <span>{forReview.length}</span>
            </button>}
            <button type="button" disabled={Boolean(pendingOrderType)} onClick={() => setShowOrderView(current => !current)}>
              <ListFilter aria-hidden />{showOrderView ? "返回渠道分组" : "调整模型排序"}
            </button>
          </div>
        </div>
      )}

      {groupedView && !loading && typeModels.length > 0 && <>
        <ModelFilters models={typeModels} matching={filteredModels.length} filters={scope} onChange={setScope}
          version={currentVersion} pendingChecks={pendingChecks} refresh={() => void loadModels(undefined, true)}
          locked={candidateSaving || !!pendingOrderType} />
        {credentialHealthError && <p role="status" className={styles.readFailure}>{credentialHealthError}，请重新检查。</p>}
      </>}
      {canManageModels && !isExtractTab && showOrderView && (
        <div data-testid="model-order-save-bar" className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
          orderSaveState === "dirty" ? "border-blue-300 bg-blue-50 text-blue-800"
          : orderSaveState === "saving" ? "border-blue-300 bg-blue-50 text-blue-800"
          : orderSaveState === "saved" ? "border-emerald-300 bg-emerald-50 text-emerald-800"
          : orderSaveState === "failed" ? "border-red-300 bg-red-50 text-red-800"
          : "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)]"
        }`}>
          <div>
            <p className="text-xs font-semibold">
              {orderSaveState === "dirty" ? `${MODEL_TYPE_CONFIG[pendingOrderType || activeType].label}排序已修改，尚未保存`
                : orderSaveState === "saving" ? "正在校验、预览并发布排序…"
                  : orderSaveState === "saved" ? "排序已发布，刷新页面仍会保持"
                    : orderSaveState === "failed" ? "排序流程未确认完成，请核对候选与当前顺序"
                      : "拖拽、置顶或输入序号后，请点击“保存排序”"}
            </p>
            <p className="mt-0.5 text-[11px] opacity-80">保存会为本次排序建立独立候选，并完成校验、差异预览、原子发布和数据库读回。</p>
          </div>
          <div className="flex items-center gap-2">
            {orderSaveState === "dirty" && (
              <button type="button" onClick={() => void discardPendingOrder()} className="rounded-lg border border-current/25 bg-white px-3 py-2 text-xs font-semibold hover:bg-white/70">
                放弃修改
              </button>
            )}
            <button
              type="button"
              data-testid="save-model-order"
              onClick={() => void savePendingOrder()}
              disabled={orderSaveState !== "dirty"}
              className="rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {orderSaveState === "saving" ? "保存中…" : "保存排序"}
            </button>
          </div>
        </div>
      )}

      {/* ── 模型列表 / 提取插件选择 ── */}
      {isExtractTab ? (
        /* ── 三合一提取插件：统一配置，分能力展示状态 ── */
        <div className="space-y-6">

          {/* ====== 三合一提取统一配置 ====== */}
          <div className="rounded-xl border border-teal-500/20 bg-teal-500/5 p-6 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-teal-500/10 flex items-center justify-center text-2xl">📝</div>
              <div>
                <h4 className="text-base font-bold text-[var(--foreground)]">三合一提取插件</h4>
                <p className="text-xs text-[var(--muted-foreground)]">统一管理视频下载、单条文案、博主批量与关键词搜索；同一时刻仅一个插件生效</p>
              </div>
            </div>

            {/* 文案提取单价兼容设置（仅当无插件时显示） */}
            {pluginError && <p role="alert" className={styles.readFailure}>插件列表读取失败。<button type="button" onClick={() => void loadPlugins()}>重新读取</button></p>}
            {!pluginError && !pluginsLoading && singleTextPlugins.length === 0 && canManagePaymentSettings && (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm">⚠️</span>
                  <span className="text-sm font-semibold text-amber-600">尚未配置三合一提取插件，付费提交将保持关闭</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-[var(--muted-foreground)]">文案提取单价：</span>
                  <span className="text-lg font-bold text-[var(--muted-foreground)]">¥</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={!extractBaseline || extractPriceSaving}
                    value={extractPrice}
                    onChange={(e) => setExtractPrice(e.target.value)}
                    className="w-28 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-lg font-bold text-[var(--foreground)] outline-none focus:border-[var(--primary)] transition"
                    placeholder={extractBaseline ? "0.02" : "待核对"}
                  />
                  <span className="text-sm text-[var(--muted-foreground)]">元/次</span>
                  <button
                    onClick={handleSaveExtractPrice}
                    disabled={!extractBaseline || extractPriceSaving}
                    className="ml-auto px-4 py-2 rounded-lg bg-teal-600 text-white font-bold hover:bg-teal-700 transition disabled:opacity-50"
                  >
                    {extractPriceSaving ? "保存中..." : "保存单价"}
                  </button>
                </div>
                <p className="text-xs text-[var(--muted-foreground)]">请在「插件管理」中添加三合一提取插件（role=coze_multifunction_extract）</p>
              </div>
            )}
            {singleTextPlugins.length === 0 && !canManagePaymentSettings && (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm text-amber-700">
                尚未配置三合一提取插件；价格规则需由负责计费的管理员维护。
              </div>
            )}

            {/* 插件下拉选择 + 保存按钮 */}
            {pluginsLoading ? (
              <div className="flex items-center justify-center py-6">
                <svg className="animate-spin w-5 h-5 text-teal-600" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                <span className="ml-2 text-sm text-[var(--muted-foreground)]">加载插件中...</span>
              </div>
            ) : singleTextPlugins.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <label className="text-sm font-medium text-[var(--foreground)] shrink-0">选择插件：</label>
                  <select
                    value={selectedSingleTextPluginId}
                    onChange={(e) => setSelectedSingleTextPluginId(e.target.value)}
                    disabled={pluginSaving === "shared"}
                    className="flex-1 px-3 py-2.5 rounded-lg border border-teal-500/30 bg-[var(--card)] text-sm font-medium text-[var(--foreground)] outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500/20 transition cursor-pointer disabled:opacity-50"
                  >
                    {singleTextPlugins.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — ¥{Number(p.price_per_use || 0).toFixed(2)}/次 {p.is_active ? '✓ 生效中' : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => {
                      if (!selectedSingleTextPluginId) return;
                      const plugin = singleTextPlugins.find(p => p.id === selectedSingleTextPluginId);
                      if (plugin) handleSavePlugin(selectedSingleTextPluginId, plugin.role, "shared");
                    }}
                    disabled={pluginSaving === "shared" || !selectedSingleTextPluginId || selectedSingleTextPluginId === singleTextPlugins.find(p => p.is_active)?.id}
                    className="px-4 py-2.5 rounded-lg bg-teal-600 text-white text-sm font-bold hover:bg-teal-700 transition disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    {pluginSaving === "shared" ? "保存中..." : "保存并统一生效"}
                  </button>
                </div>
                {/* 选中插件与当前生效插件不一致时的提示 */}
                {selectedSingleTextPluginId && selectedSingleTextPluginId !== singleTextPlugins.find(p => p.is_active)?.id && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-600">
                    <span>⚠️</span>
                    <span>已选择新插件，保存后四项提取能力同时切换</span>
                  </div>
                )}
                {/* 当前生效插件详情 */}
                {(() => {
                  const activePlugin = singleTextPlugins.find(p => p.is_active);
                  if (!activePlugin) return null;
                  return (
                    <div className="flex items-center gap-3 p-3 rounded-xl border border-teal-500/30 bg-teal-500/8">
                      <div className="w-2.5 h-2.5 rounded-full bg-teal-500 shadow-sm shadow-teal-500/50 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-[var(--foreground)]">{activePlugin.name}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-teal-500/20 text-teal-600 font-bold">生效中</span>
                        </div>
                        {activePlugin.description && (
                          <p className="text-xs text-[var(--muted-foreground)] mt-0.5">{activePlugin.description}</p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs text-[var(--muted-foreground)]">单价</p>
                        <p className="text-sm font-bold text-teal-600">¥{Number(activePlugin.price_per_use || 0).toFixed(2)}/次</p>
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="text-center py-6 text-[var(--muted-foreground)]">
                <span className="text-3xl block mb-2">📝</span>
                <p className="text-sm">暂无三合一提取插件</p>
                <p className="text-xs mt-1">请在「插件管理」中添加 role=coze_multifunction_extract 的插件</p>
              </div>
            )}
          </div>

          {/* ====== 批量与搜索能力（共用状态） ====== */}
          <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-6 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-violet-500/10 flex items-center justify-center text-2xl">📋</div>
              <div>
                <h4 className="text-base font-bold text-[var(--foreground)]">批量与搜索提取</h4>
                <p className="text-xs text-[var(--muted-foreground)]">共用上方三合一插件，不再设置独立通道</p>
              </div>
            </div>

            {pluginsLoading ? (
              <div className="flex items-center justify-center py-6 text-sm text-[var(--muted-foreground)]">读取统一配置中...</div>
            ) : (() => {
              const activePlugin = batchTextPlugins.find(p => p.is_active);
              return activePlugin ? (
                <div className="flex items-center gap-3 p-3 rounded-xl border border-violet-500/30 bg-violet-500/8">
                  <div className="w-2.5 h-2.5 rounded-full bg-violet-500 shadow-sm shadow-violet-500/50 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[var(--foreground)]">{activePlugin.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-600 font-bold">共享生效</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--muted)] text-[var(--muted-foreground)]">博主批量</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--muted)] text-[var(--muted-foreground)]">关键词搜索</span>
                    </div>
                    <p className="text-xs text-[var(--muted-foreground)] mt-1">配置与价格继承自三合一提取插件</p>
                  </div>
                  <p className="text-sm font-bold text-violet-600 shrink-0">¥{Number(activePlugin.price_per_use || 0).toFixed(2)}/次</p>
                </div>
              ) : (
                <div className="text-center py-6 text-[var(--muted-foreground)]">
                  <span className="text-3xl block mb-2">📋</span>
                  <p className="text-sm">三合一提取插件尚未启用</p>
                  <p className="text-xs mt-1">请在上方统一配置区选择并保存</p>
                </div>
              );
            })()}
          </div>

          {/* ====== 视频提取能力（共用状态） ====== */}
          <div className="rounded-xl border border-orange-500/20 bg-orange-500/5 p-6 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-orange-500/10 flex items-center justify-center text-2xl">🎬</div>
              <div>
                <h4 className="text-base font-bold text-[var(--foreground)]">视频提取</h4>
                <p className="text-xs text-[var(--muted-foreground)]">共用上方三合一插件，不再设置独立视频通道</p>
              </div>
            </div>

            {pluginsLoading ? (
              <div className="flex items-center justify-center py-6 text-sm text-[var(--muted-foreground)]">读取统一配置中...</div>
            ) : (() => {
              const activePlugin = videoPlugins.find(p => p.is_active);
              return activePlugin ? (
                <div className="flex items-center gap-3 p-3 rounded-xl border border-orange-500/30 bg-orange-500/8">
                  <div className="w-2.5 h-2.5 rounded-full bg-orange-500 shadow-sm shadow-orange-500/50 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[var(--foreground)]">{activePlugin.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-orange-500/20 text-orange-600 font-bold">共享生效</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--muted)] text-[var(--muted-foreground)]">视频下载</span>
                    </div>
                    <p className="text-xs text-[var(--muted-foreground)] mt-1">配置与价格继承自三合一提取插件</p>
                  </div>
                  <p className="text-sm font-bold text-orange-600 shrink-0">¥{Number(activePlugin.price_per_use || 0).toFixed(2)}/次</p>
                </div>
              ) : (
                <div className="text-center py-6 text-[var(--muted-foreground)]">
                  <span className="text-3xl block mb-2">🎬</span>
                  <p className="text-sm">三合一提取插件尚未启用</p>
                  <p className="text-xs mt-1">请在上方统一配置区选择并保存</p>
                </div>
              );
            })()}
          </div>

          {/* ====== 计费规则说明 ====== */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-3">
              <span className="text-sm font-semibold text-[var(--foreground)]">计费规则</span>
              <div className="space-y-2 text-xs text-[var(--muted-foreground)]">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-teal-500 shrink-0" />
                  视频、单条文案、批量与搜索共用三合一插件单价
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-violet-500 shrink-0" />
                  按成功返回的有效结果条数结算
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-orange-500 shrink-0" />
                  四项能力使用同一凭据、成本价与售价
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 shrink-0" />
                  提取失败不扣费
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                  管理员与用户统一计费
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-3">
              <span className="text-sm font-semibold text-[var(--foreground)]">当前生效</span>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-[var(--muted-foreground)]">三合一提取：</span>
                  {singleTextPlugins.find(p => p.is_active) ? (
                    <span className="text-sm font-bold text-teal-600">{singleTextPlugins.find(p => p.is_active)!.name}（¥{Number(singleTextPlugins.find(p => p.is_active)!.price_per_use || 0).toFixed(2)}/次）</span>
                  ) : (
                    <span className="text-sm text-amber-600">未启用，付费提交已关闭</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {["视频下载", "单条文案", "博主批量", "关键词搜索"].map((capability) => (
                    <span key={capability} className="text-[11px] px-2 py-1 rounded-full border border-[var(--border)] bg-[var(--muted)]/45 text-[var(--muted-foreground)]">{capability}</span>
                  ))}
                </div>
              </div>
              <p className="text-[10px] text-[var(--muted-foreground)] mt-2">
                单价和凭据在「插件管理」中设置；此处激活一次，四项能力同步生效
              </p>
            </div>
          </div>
        </div>
      ) : loading ? (
        <div className="text-center py-12 text-[var(--muted-foreground)]">
          <svg className="animate-spin w-6 h-6 mx-auto mb-2" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          加载中...
        </div>
      ) : catalogError ? (
        <div className={styles.readFailure} role="alert">
          当前模型目录读取失败，请重新读取后核对配置。
          <button type="button" onClick={() => void loadModels()}>重读目录</button>
        </div>
      ) : !hasVisibleModels && typeModels.length > 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] px-4 py-10 text-center text-sm text-[var(--muted-foreground)]">
          <p>当前筛选下没有匹配的{tc.label}</p>
          <button
            type="button"
            className="mt-2 rounded px-2 py-1 text-[var(--primary)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
            onClick={() => {
              setSearchQuery("");
              setReviewOnly(false);
              setScope(defaultScope);
              setChannelByType((current) => ({ ...current, [activeType]: "all" }));
            }}
          >
            清除筛选
          </button>
        </div>
      ) : !hasVisibleModels ? (
        <div className="text-center py-12 text-[var(--muted-foreground)]">
          <tc.Icon className="mx-auto mb-3" size={32} aria-hidden />
          <p className="text-lg font-medium">暂无{tc.label}</p>
          {!canManageModels ? (
            <p className="text-sm mt-1">当前没有可查看的模型</p>
          ) : activeType === "text" ? (
            <p className="text-sm mt-1">点击「添加对话模型」创建你的第一个对话模型</p>
          ) : (
            <p className="text-sm mt-1">点击「添加模型」添加你的第一个{tc.label.replace("模型", "")}模型</p>
          )}
          {canManageModels && activeType === "video" && typeCounts.video === 0 && (
            <button
              onClick={() => handleAdd("video")}
              className="mt-4 px-5 py-2.5 rounded-lg bg-gradient-to-r from-orange-500 to-red-500 text-white font-bold hover:opacity-90 transition"
            >
              + 添加第一个视频模型
            </button>
          )}
          {canManageModels && activeType === "drawing" && typeCounts.drawing === 0 && (
            <button
              onClick={() => handleAdd("drawing")}
              className="mt-4 px-5 py-2.5 rounded-lg bg-gradient-to-r from-purple-500 to-pink-500 text-white font-bold hover:opacity-90 transition"
            >
              + 添加第一个绘图模型
            </button>
          )}
          {canManageModels && activeType === "text" && typeCounts.text === 0 && (
            <button
              onClick={() => handleAdd("text")}
              className="mt-4 px-5 py-2.5 rounded-lg bg-gradient-to-r from-blue-500 to-cyan-500 text-white font-bold hover:opacity-90 transition"
            >
              + 添加第一个对话模型
            </button>
          )}
        </div>
      ) : (
        <div className={canManageModels ? styles.list : styles.readList}>
          {!canManageModels && <div className={styles.readHeader}>
            <span role="status">{tc.label} · {filteredModels.length} 项{query ? "匹配" : ""}</span>
            <span>计费方式与售价</span>
          </div>}
          {/* ── 封面工作流插件选择器（仅绘图模型Tab显示） ── */}
          {canManagePlugins && activeType === "drawing" && pluginError && <p role="alert" className={styles.readFailure}>插件列表读取失败。<button type="button" onClick={() => void loadPlugins()}>重新读取</button></p>}
          {canManagePlugins && activeType === "drawing" && coverPlugins.length > 0 && (
            <div className="rounded-xl border border-purple-500/20 bg-purple-500/5 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center text-base">🔄</div>
                <div>
                  <h4 className="text-sm font-bold text-[var(--foreground)]">封面工作流插件</h4>
                  <p className="text-[10px] text-[var(--muted-foreground)]">选择封面生成使用的工作流插件，也可直接使用下方绘图模型</p>
                </div>
              </div>
              <div className="space-y-2">
                {coverPlugins.map((p) => {
                  const isActive = p.is_active;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center gap-3 p-3 rounded-lg border transition-all ${
                        isActive
                          ? "border-purple-500/40 bg-purple-500/10"
                          : "border-[var(--border)] bg-[var(--card)] hover:border-[var(--foreground)]/20"
                      }`}
                    >
                      <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${isActive ? "bg-purple-500" : "bg-[var(--muted-foreground)]/30"}`} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[var(--foreground)]">{p.name}</span>
                          {isActive && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-purple-500/20 text-purple-600 font-bold">生效中</span>}
                        </div>
                        {p.description && <p className="text-[10px] text-[var(--muted-foreground)] truncate">{p.description}</p>}
                      </div>
                      <span className="text-xs font-bold text-purple-600 shrink-0">¥{Number(p.price_per_use || 0).toFixed(2)}/次</span>
                      {!isActive && (
                        <button
                          onClick={() => handleSavePlugin(p.id, p.role, "cover")}
                          disabled={pluginSaving === "cover"}
                          className="px-3 py-1 rounded-lg border border-purple-500/30 text-purple-600 text-[10px] font-bold hover:bg-purple-500/10 transition disabled:opacity-50 shrink-0"
                        >
                          {pluginSaving === "cover" ? "切换中..." : "切换"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {groupedView ? displayedGroups.map((group) => (
            <section key={group.id} data-model-channel-group={group.id} aria-labelledby={`model-channel-${group.id}`} className={styles.group}>
              <ChannelTitle group={group} />
              <div role="table" data-kind={activeType} aria-labelledby={`model-channel-${group.id}`} className={styles.table}>
                <CatalogColumns />
                {group.models.map(renderModelCard)}
              </div>
            </section>
          )) : filteredModels.map(renderModelCard)}
        </div>
      )}

      {canManageModels && token && showExchange && isExchangeType(activeType) && (
        <ModelExchangePanel token={token} models={available.map(model => ({ ...model }))} activeType={activeType}
          onClose={() => setShowExchange(false)}
          onStaged={(id) => {
            setShowExchange(false);
            setFocusReleaseId(id);
            setCandidateNotice({ kind: "staged", receipt: { id, version: null }, message: "批量候选已保存，请核对发布差异。" });
            setModelPoolReleaseRefreshKey(value => value + 1);
          }}
        />
      )}
      {canManageModels && showDialog && (
        <UnifiedModelDialog
          model={editingModel as Record<string, unknown> | null}
          initialDraft={modelDraft || undefined}
          credentialSources={editingModel ? [] : models.flatMap(model => {
            if (model.model_type !== dialogModelType || model.is_active === false || model.is_hidden === true) return [];
            if (!isExchangeType(model.model_type)) return [];
            const row = portableExchangeRow(model.model_type, { ...model });
            return row?.credential_source ? [row] : [];
          })}
          modelType={dialogModelType as "drawing" | "text" | "video"}
          onSave={handleSave}
          onClose={() => { if (!candidateWriteLock.current) { setShowDialog(false); setEditingModel(null); } }}
          saving={candidateSaving}
          saveBlocked={candidateUncertain}
          saveError={modelSaveError}
          token={token || undefined}
        />
      )}
      </>}
    </div>
  );
}
