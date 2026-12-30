import { getAiVideoPageInputCapabilities } from "@/lib/ai-video-page-capabilities";
import { storyboardAutomaticInputIssue } from "@/lib/storyboard-video-inputs";
import { WorkspaceDirectoryReadbackRequest } from "@/lib/server/member-model-catalog";
import { videoCatalogIssue } from "@/lib/video-page-catalog";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import {
  authorizeAdminCapability,
  readAdminStepUpSnapshot,
} from "@/lib/server/admin-governance-authority";
import { readImagePublicationStates } from "@/lib/image-model-availability";
import { getImageModelCapabilities } from "@/lib/image-model-capabilities";
import { resolveImageResolutionPrice } from "@/lib/image-resolution-pricing";
import { formatModelPrice, modelConnectionSummary } from "@/lib/model-connection-summary";
import { RETIRED_MODEL_PROVIDER } from "@/lib/model-retirement";
import { inspectVideoModelActivationReadiness, type VideoActivationBinding } from "@/lib/model-activation-gate";
import { getVideoBillingUnit, getVideoDurationCapabilities, getVideoResolutionCapabilities } from "@/lib/video-model-capabilities";
import { requireVideoPriceSnapshot } from "@/lib/video-terminal-finalizer";
import { getVideoTokenPublicPricing } from "@/lib/video-token-billing";
import {
  VIDEO_MODEL_SURFACE_ORDER_SETTING_KEY,
  parseVideoModelSurfaceOrders,
  type VideoModelOrderSurface,
  type VideoModelSurfaceOrders,
} from "@/lib/video-model-surface-order";
import {
  IMAGE_MODEL_SURFACE_ORDER_SETTING_KEY,
  parseImageModelSurfaceOrders,
  type ImageModelOrderSurface,
  type ImageModelSurfaceOrders,
} from "@/lib/image-model-surface-order";
import {
  WORKSPACE_MODEL_SURFACES,
  evaluateWorkspaceModelCompatibility,
  type WorkspaceModelKind,
  type WorkspaceModelSurface,
} from "@/lib/workspace-model-policy";
import {
  WORKSPACE_MODEL_ASSIGNMENT_SETTING_KEY,
  WORKSPACE_MODEL_CANDIDATE_BLOCKS_SETTING_KEY,
  isWorkspaceModelCandidateBlocked,
  isWorkspaceModelAssigned,
  parseWorkspaceModelCandidateBlocks,
  parseWorkspaceModelAssignmentOverrides,
} from "@/lib/workspace-model-assignment-settings";
import { saveWorkspaceModelMutation, stageLegacyWorkspaceMutation } from "@/lib/server/platform-configuration-compatibility";
import { sameOrigin } from "@/commerce/server/auth";
import { isVideoCatalogDisplaySurface } from "@/lib/video-workspace-catalog";
import { isRetiredVideoWorkspaceModel } from "@/lib/server/video-workspace-eligibility";
import { publicVideoModelCompatibilityMessage, publicVideoModelInputCompatibilityCode } from "@/lib/video-model-public-status";
import { videoModelInputLabel } from "@/lib/video-model-selection-state";
import { getVideoInputContract } from "@/lib/video-input-contract";
import { videoBillingAdapterAdmission, videoOperatorSubmissionAdmission } from "@/lib/video-model-availability";

import { toPublicModelId } from "@/lib/public-model-dto";
import { workspaceCatalogReadbackSource, type WorkspaceCatalogReadbackModel } from "@/lib/workspace-catalog-readback";
import { PlatformConfigurationError, readCurrentPlatformConfiguration } from "@/lib/server/platform-configuration-admin";

async function readWorkspacePublication() {
  try {
    const current = await readCurrentPlatformConfiguration("workspace-models");
    if (!current) return { status: "unversioned" };
    const version = Number(current.release.release_version);
    return Number.isSafeInteger(version) && version > 0
      ? { status: "published", version }
      : { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

const noStoreHeaders = { "Cache-Control": "no-store, max-age=0" };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

async function authorizeWorkspaceRead(request: NextRequest) {
  return authorizeAdminCapability(request, "models.view", {
    operation: "workspace_models_view",
  });
}

async function authorizeWorkspaceWrite(request: NextRequest) {
  return authorizeAdminCapability(request, "models.manage", {
    requireStepUp: true,
    operation: "workspace_models_manage",
  });
}

function definition(surface: WorkspaceModelSurface) {
  return WORKSPACE_MODEL_SURFACES.find((entry) => entry.id === surface) || null;
}

function imagePriceReady(model: Record<string, unknown>) {
  const capabilities = getImageModelCapabilities(model);
  return capabilities.resolutionOptions.length > 0 && capabilities.resolutionOptions.every((resolution) => {
    const cost = resolveImageResolutionPrice(model, resolution, "cost");
    const selling = resolveImageResolutionPrice(model, resolution, "selling");
    return Number.isFinite(cost) && cost >= 0 && Number.isFinite(selling) && selling >= cost;
  });
}

function videoPriceReady(model: Record<string, unknown>) {
  const config = model.api_protocol_config as Record<string, unknown> | undefined;
  if (config?.provider_billing_unit === "token") {
    const publicPricing = getVideoTokenPublicPricing(model);
    const costs = config.token_cost_prices_per_million as Record<string, unknown> | undefined;
    return publicPricing !== null && Object.keys(publicPricing.salePricesPerMillion).every(key => {
      const cost = costs?.[key];
      return typeof cost === "number" && Number.isFinite(cost) && cost > 0 && cost <= Number.MAX_SAFE_INTEGER;
    });
  }
  const resolution = getVideoResolutionCapabilities(model);
  const duration = getVideoDurationCapabilities(model);
  try {
    requireVideoPriceSnapshot(model, resolution.defaultResolution, duration.defaultDuration);
    return true;
  } catch {
    return false;
  }
}

function safeProviderUrl(endpoint: unknown) {
  try {
    const url = new URL(String(endpoint || ""));
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
    return `${url.protocol}//${url.host}/`;
  } catch {
    return "";
  }
}

function modelPresentation(kind: WorkspaceModelKind, model: Record<string, unknown>) {
  const endpoint = String(model.api_endpoint || "");
  const config = record(model.api_protocol_config);
  const connection = modelConnectionSummary(endpoint, config);
  const providerUrl = safeProviderUrl(endpoint);
  const channelLabel = [connection.provider, connection.group]
    .filter((value, index, values) => value && value !== "分组待核对" && values.indexOf(value) === index)
    .join(" · ");
  const channel = { provider: String(model.provider || ""), providerUrl, providerHost: connection.host, channelLabel };
  if (kind === "image") {
    const capabilities = getImageModelCapabilities(model);
    return {
      ...channel,
      priceLabels: capabilities.resolutionOptions.map((resolution) => `${resolution} 售 ¥${formatModelPrice(resolveImageResolutionPrice(model, resolution, "selling"))}`),
      costLabels: capabilities.resolutionOptions.map((resolution) => `${resolution} 成本 ¥${formatModelPrice(resolveImageResolutionPrice(model, resolution, "cost"))}`),
    };
  }
  const capabilities = getVideoResolutionCapabilities(model);
  const billingUnit = getVideoBillingUnit(model);
  if (billingUnit === "token" || config.provider_billing_unit === "token") {
    const pricing = getVideoTokenPublicPricing(model);
    const costs = record(config.token_cost_prices_per_million);
    const priceLabels: string[] = [], costLabels: string[] = [];
    for (const [key, sale] of Object.entries(pricing?.salePricesPerMillion || {})) {
      const [resolution, reference] = key.split(":");
      const label = resolution + (reference === "reference_video" ? " 含参考视频" : " 无参考视频");
      priceLabels.push(label + " 售 ¥" + formatModelPrice(sale) + "/百万 Token");
      const cost = costs[key];
      costLabels.push(label + (typeof cost === "number" && Number.isFinite(cost) && cost > 0
        ? " 成本 ¥" + formatModelPrice(cost) + "/百万 Token" : " 成本待配置"));
    }
    return { ...channel,
      priceLabels: priceLabels.length ? priceLabels : ["按实际 Token 结算 · 售价待配置"],
      costLabels: costLabels.length ? costLabels : ["按实际 Token 结算 · 成本待配置"],
    };
  }
  const unit = billingUnit === "output_second" ? "/输出秒" : "/次";
  const options = capabilities.options.length > 0 ? capabilities.options : [""];
  return {
    ...channel,
    priceLabels: options.map((resolution) => `${resolution ? `${resolution} ` : ""}售 ¥${formatModelPrice(capabilities.publicPrices[resolution] ?? model.price_per_use)}${unit}`),
    costLabels: options.map((resolution) => `${resolution ? `${resolution} ` : ""}成本 ¥${formatModelPrice(capabilities.costPrices[resolution] ?? model.cost_price)}${unit}`),
  };
}

function imageOrderForSurface(orders: ImageModelSurfaceOrders, surface: WorkspaceModelSurface, modelId: string) {
  const key = imageOrderKey(surface);
  if (!key) return null;
  const value = orders[key][modelId];
  return Number.isFinite(value) ? value : null;
}

function videoOrderForSurface(orders: VideoModelSurfaceOrders, surface: WorkspaceModelSurface, modelId: string) {
  const key = videoOrderKey(surface);
  if (!key) return null;
  const value = orders[key][modelId];
  return Number.isFinite(value) ? value : null;
}

function imageOrderKey(surface: WorkspaceModelSurface): ImageModelOrderSurface | null {
  if (surface === "publish-center-image") return "publish-center-image";
  if (surface === "image-workbench") return "image-workbench";
  if (surface === "cover-studio") return "cover-studio";
  if (surface === "storyboard-image") return "storyboard-workbench";
  if (surface === "free-canvas-image") return "free-canvas";
  if (surface === "film-studio-image") return "film-studio";
  return null;
}

function videoOrderKey(surface: WorkspaceModelSurface): VideoModelOrderSurface | null {
  if (surface === "publish-center-video") return "publish-center-video";
  if (surface === "video-page") return "ai-video";
  if (surface === "storyboard-video") return "storyboard";
  if (surface === "free-canvas-video") return "free-canvas";
  if (surface === "film-studio-video") return "film-studio";
  if (surface === "commerce-generation-video") return surface;
  if (surface === "commerce-video") return "commerce-agent";
  return null;
}

function availabilityMessage(input: {
  active: boolean;
  hidden: boolean;
  priceReady: boolean;
  configured: boolean;
  inactiveReason?: string;
}) {
  if (!input.configured) return "接口凭据尚未就绪";
  if (!input.priceReady) return "成本价或销售价配置不完整";
  if (!input.active) return input.inactiveReason || "接口与密钥已保存；该模型记录当前处于停用状态";
  if (input.hidden) return "模型已保存到资源池，普通用户目录暂不展示";
  return "生成已启用，可提交";
}

function missingImageProtocolConfigColumn(error: unknown) {
  const message = String((error as { message?: unknown } | null)?.message || "");
  const code = String((error as { code?: unknown } | null)?.code || "");
  return code === "42703" || code === "PGRST204"
    || /api_protocol_config.*cover_models|cover_models.*api_protocol_config|column.*api_protocol_config.*does not exist/iu.test(message);
}

async function readImageResourcePool(
  db: ReturnType<typeof getSupabaseAdminClient>,
): Promise<Record<string, unknown>[]> {
  const selection = "id,name,model_name,provider,api_endpoint,cost_price,selling_price,supports_image_input,is_active,is_hidden,sort_order,api_protocol_config";
  const primary = await db.from("cover_models").select(selection)
    .order("sort_order", { ascending: true }).order("id", { ascending: true });
  if (!primary.error) return (primary.data || []) as Record<string, unknown>[];
  if (!missingImageProtocolConfigColumn(primary.error)) throw new Error("生图模型资源池暂不可读取");
  const fallback = await db.from("cover_models")
    .select("id,name,model_name,provider,api_endpoint,cost_price,selling_price,supports_image_input,is_active,is_hidden,sort_order")
    .order("sort_order", { ascending: true }).order("id", { ascending: true });
  if (fallback.error) throw new Error("生图模型资源池暂不可读取");
  return ((fallback.data || []) as Record<string, unknown>[])
    .map((model): Record<string, unknown> => ({ ...model, api_protocol_config: {} }));
}

async function readCatalog() {
  const db = getSupabaseAdminClient();
  const [imageRows, imagePublicationStates, videoResult, imageOrderResult, videoOrderResult, assignmentResult, candidateBlockResult] = await Promise.all([
    readImageResourcePool(db),
    readImagePublicationStates(db),
    db.from("video_models").select("id,name,model_name,provider,protocol_type,api_endpoint,api_key,price_per_use,cost_price,duration_seconds,max_duration,supports_image_input,requires_image,is_active,is_hidden,sort_order,api_protocol_config,icon_url").order("sort_order", { ascending: true }).order("id", { ascending: true }),
    db.from("platform_settings").select("setting_value").eq("setting_key", IMAGE_MODEL_SURFACE_ORDER_SETTING_KEY).maybeSingle(),
    db.from("platform_settings").select("setting_value").eq("setting_key", VIDEO_MODEL_SURFACE_ORDER_SETTING_KEY).maybeSingle(),
    db.from("platform_settings").select("setting_value").eq("setting_key", WORKSPACE_MODEL_ASSIGNMENT_SETTING_KEY).maybeSingle(),
    db.from("platform_settings").select("setting_value").eq("setting_key", WORKSPACE_MODEL_CANDIDATE_BLOCKS_SETTING_KEY).maybeSingle(),
  ]);
  if (videoResult.error) throw new Error("视频模型资源池暂不可读取");
  if (imageOrderResult.error || videoOrderResult.error || assignmentResult.error || candidateBlockResult.error) throw new Error("工作台模型排序暂不可读取");
  const imageOrders = parseImageModelSurfaceOrders(imageOrderResult.data?.setting_value);
  const videoOrders = parseVideoModelSurfaceOrders(videoOrderResult.data?.setting_value);
  const assignmentOverrides = parseWorkspaceModelAssignmentOverrides(assignmentResult.data?.setting_value);
  const candidateBlocks = parseWorkspaceModelCandidateBlocks(candidateBlockResult.data?.setting_value);

  const imageModels = imageRows
    .filter((model) => model.provider !== RETIRED_MODEL_PROVIDER);
  const imagePublicationStateById = new Map(
    imagePublicationStates.map((state) => [String(state.model.id || ""), state]),
  );
  const images = imageModels.map((model) => {
    const state = imagePublicationStateById.get(String(model.id || "")) || null;
    const mergedModel: Record<string, unknown> = state?.model
      ? { ...model, ...state.model }
      : model;
    return { model: mergedModel, state };
  });
  const videos = ((videoResult.data || []) as Record<string, unknown>[])
    .filter((model) => !isRetiredVideoWorkspaceModel(model));

  const surfaces = WORKSPACE_MODEL_SURFACES.map((surface) => {
    const source = surface.kind === "image" ? images.map((entry) => entry.model) : videos;
    const models = source.map((model) => {
      const id = String(model.id || "");
      const compatibility = evaluateWorkspaceModelCompatibility(surface.kind, model, surface.id);
      const active = model.is_active === true;
      const hidden = model.is_hidden === true;
      const protocol = model.api_protocol_config && typeof model.api_protocol_config === "object" && !Array.isArray(model.api_protocol_config)
        ? model.api_protocol_config as Record<string, unknown>
        : {};
      const inactiveReason = surface.kind === "image"
        ? String(protocol.public_unavailable_reason || "").trim()
        : "";
      const imageState = surface.kind === "image"
        ? images.find((entry) => String(entry.model.id || "") === id)?.state
        : null;
      const configured = surface.kind === "image"
        ? imageState?.configured === true
        : Boolean(String(model.api_key || "").trim());
      const priceReady = surface.kind === "image" ? imagePriceReady(model) : videoPriceReady(model);
      const activationBinding: VideoActivationBinding | null = surface.kind === "video"
        ? {
            id: String(model.id || ""),
            model_name: String(model.model_name || ""),
            provider: String(model.provider || ""),
            protocol_type: String(model.protocol_type || ""),
            api_endpoint: String(model.api_endpoint || ""),
            api_key: String(model.api_key || ""),
            api_protocol_config: model.api_protocol_config,
          }
        : null;
      const activation = activationBinding
        ? inspectVideoModelActivationReadiness(activationBinding)
        : { ready: true, reason: "not_applicable" };
      const operatorAdmission = surface.kind === "video" ? videoOperatorSubmissionAdmission(protocol, model) : { ready: true, code: "" };
      const capabilitiesVerified = protocol.capability_contract_verified !== false;
      const billingAdmission = surface.kind === "video" ? videoBillingAdapterAdmission(protocol) : { ready: true, code: "" };
      const compatibilityCode = publicVideoModelInputCompatibilityCode(compatibility.issues) || operatorAdmission.code || billingAdmission.code;
      const compatibilityMessage = surface.kind === "video" ? publicVideoModelCompatibilityMessage(compatibilityCode) : "";
      const publishable = compatibility.compatible && active && !hidden && configured && priceReady
        && (surface.kind !== "video" || (operatorAdmission.ready && billingAdmission.ready));
      const assigned = isWorkspaceModelAssigned(assignmentOverrides, surface.kind, model, surface.id);
      const catalogDisplayable = !hidden;
      const visibleNow = assigned && catalogDisplayable;
      const order = surface.kind === "image"
        ? imageOrderForSurface(imageOrders, surface.id, id)
        : videoOrderForSurface(videoOrders, surface.id, id);
      return {
        id,
        publicId: toPublicModelId(surface.kind === "image" ? "cover" : "video", id),
        name: String(model.name || model.model_name || id),
        icon_url: String(model.icon_url || ""),
        modelName: String(model.model_name || ""),
        kind: surface.kind,
        assigned,
        compatible: compatibility.compatible,
        publishable,
        catalogDisplayable,
        visibleNow,
        active,
        hidden,
        priceReady,
        activationReady: activation.ready,
        activationReason: activation.reason,
        compatibilityCode,
        capabilitiesVerified,
        availabilityMessage: compatibilityMessage || availabilityMessage({ active, hidden, priceReady, configured, inactiveReason }),
        capabilityLabels: surface.kind === "video"
          ? [videoModelInputLabel({ id, ...getVideoInputContract(model), capabilitiesVerified }), ...compatibility.capabilityLabels]
          : compatibility.capabilityLabels,
        issues: compatibility.issues,
        warnings: compatibility.warnings,
        order,
        fallbackOrder: Number(model.sort_order) || 0,
        ...modelPresentation(surface.kind, model),
      };
    }).filter((model) => model.assigned || (model.catalogDisplayable
      && (model.compatible || isVideoCatalogDisplaySurface(surface.id))
      && !isWorkspaceModelCandidateBlocked(candidateBlocks, model.id))).sort((left, right) => {
      if (left.assigned !== right.assigned) return left.assigned ? -1 : 1;
      const leftConfigured = left.order !== null;
      const rightConfigured = right.order !== null;
      if (leftConfigured !== rightConfigured) return leftConfigured ? -1 : 1;
      if (left.order !== right.order && left.order !== null && right.order !== null) return left.order - right.order;
      return left.fallbackOrder - right.fallbackOrder || left.name.localeCompare(right.name, "zh-CN");
    });
    return { ...surface, models };
  });
  return { surfaces };
}

function readOnlyCatalog(catalog: Awaited<ReturnType<typeof readCatalog>>) {
  return {
    surfaces: catalog.surfaces.map((surface) => ({
      id: surface.id,
      kind: surface.kind,
      label: surface.label,
      description: surface.description,
      models: surface.models
        .filter((model) => model.visibleNow)
        .map((model) => ({
          id: model.id,
          publicId: model.publicId,
          name: model.name,
          icon_url: model.icon_url,
          modelName: "",
          kind: model.kind,
          assigned: true,
          compatible: model.compatible,
          publishable: model.publishable,
          catalogDisplayable: model.catalogDisplayable,
          visibleNow: model.visibleNow,
          active: model.active,
          hidden: model.hidden,
          priceReady: model.priceReady,
          activationReady: model.activationReady,
          compatibilityCode: model.compatibilityCode,
          capabilitiesVerified: model.capabilitiesVerified,
          availabilityMessage: model.publishable ? "当前可供用户使用"
            : publicVideoModelCompatibilityMessage(model.compatibilityCode) || "当前模型暂不可提交",
          capabilityLabels: model.capabilityLabels,
          issues: [],
          warnings: [],
          order: model.order,
          fallbackOrder: model.fallbackOrder,
          provider: "",
          providerUrl: "",
          providerHost: "",
          channelLabel: "",
          priceLabels: model.priceLabels,
          costLabels: [],
        })),
    })),
  };
}

async function readPublicWorkspaceCatalog(request: NextRequest, surface: string) {
  const source = workspaceCatalogReadbackSource(surface);
  if (!source) return NextResponse.json({ error: "该页面暂未接入前台目录回读" }, { status: 400, headers: noStoreHeaders });

  try {
    const kind = source.kind;
    const route = kind === "image" ? "/api/cover-models" : "/api/video/models";
    const url = new URL(route, request.url);
    url.searchParams.set("surface", source.surface);
    // Use the same public projection as the workbench. This read is governed
    // by the admin catalog permission, without forwarding a member identity.
    const read = kind === "image" ? (await import("@/app/api/cover-models/route")).GET : (await import("@/app/api/video/models/route")).GET;
    const response = await read(new WorkspaceDirectoryReadbackRequest(url));
    const body = await response.json();
    if (!response.ok || body.error || !Array.isArray(body.models)) throw new Error("PUBLIC_WORKSPACE_CATALOG_UNAVAILABLE");
    const models: WorkspaceCatalogReadbackModel[] = body.models.map((model: Record<string, unknown>) => {
      const { id, displayName, variantLabel, capabilities } = model || {};
      if (typeof id !== "string" || typeof displayName !== "string") throw new Error("PUBLIC_WORKSPACE_MODEL_INVALID");
      const flags = capabilities as Record<string, unknown> | undefined;
      const baseReady = flags?.available === true && flags.generationReady === true && flags.priceReady === true;
      const catalogIssue = flags && kind === "video" ? videoCatalogIssue(flags) : "";
      const inputs = flags && surface === "storyboard-video" ? getAiVideoPageInputCapabilities(flags) : null;
      const inputIssue = inputs ? storyboardAutomaticInputIssue(inputs) : "";
      const selectable = baseReady && !catalogIssue && !inputIssue;
      // Only expose fixed labels. Never copy an upstream message or private binding.
      const unavailableReason = !baseReady ? (flags?.priceReady === false ? "价格待确认" : "当前配置未满足提交条件")
        : catalogIssue ? (flags?.availabilityCode === "MODEL_NOT_LISTED" ? "当前渠道目录未列出此型号" : "渠道目录待核对")
        : inputIssue && inputs?.requiresFirstFrame && inputs.requiresLastFrame
          ? "需要首帧和尾帧，请在视频创作中使用" : inputIssue.replace("视频制作", "视频创作");
      return { id, displayName, variantLabel: typeof variantLabel === "string" ? variantLabel : "",
        selectable, ...(!selectable && unavailableReason ? { unavailableReason } : {}) };
    });
    return NextResponse.json({ models }, { headers: noStoreHeaders });
  } catch {
    return NextResponse.json({ error: "前台目录暂时无法核对" }, { status: 503, headers: noStoreHeaders });
  }
}

export async function GET(request: NextRequest) {
  const authorization = await authorizeWorkspaceRead(request);
  if (!authorization.ok) return authorization.response;
  const requestedReadback = request.nextUrl.searchParams.get("readback");
  if (requestedReadback !== null) return readPublicWorkspaceCatalog(request, requestedReadback);
  const canManageModels = authorization.access.permissionKeys.includes("models.manage")
    && (await readAdminStepUpSnapshot(request, authorization.actor.userId, "models.manage")).status === "ready";
  try {
    // A concurrent commit may make this version stale, but never newer than the list being edited.
    const publication = await readWorkspacePublication();
    const catalog = await readCatalog();
    return NextResponse.json({
      ...(canManageModels ? catalog : readOnlyCatalog(catalog)),
      publication,
      access: { mode: canManageModels ? "manage" : "read" },
    }, { headers: noStoreHeaders });
  } catch (error) {
    console.error("[WorkspaceModels/Admin] GET failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "工作台模型配置暂不可读取" }, { status: 503, headers: noStoreHeaders });
  }
}

async function updateAssignment(input: {
  actorId: string;
  kind: WorkspaceModelKind;
  surface: WorkspaceModelSurface;
  modelId: string;
  enabled: boolean;
}) {
  const surface = definition(input.surface);
  if (!surface || surface.kind !== input.kind) throw new Error("工作台与模型类型不匹配");
  const db = getSupabaseAdminClient();
  const table = input.kind === "image" ? "cover_models" : "video_models";
  const result = await db.from(table).select("*").eq("id", input.modelId).maybeSingle();
  if (result.error || !result.data) throw new Error("模型不存在或资源池暂不可读取");
  const model = result.data as Record<string, unknown>;
  const retired = input.kind === "video" ? isRetiredVideoWorkspaceModel(model) : model.provider === RETIRED_MODEL_PROVIDER;
  if (retired) throw new Error("已退役模型不能发布到工作台");
  if (input.enabled && model.is_hidden === true) throw new Error("请先在模型资源池显示模型，再添加到工作台");
  if (input.enabled) {
    const blocked = await db.from("platform_settings").select("setting_value")
      .eq("setting_key", WORKSPACE_MODEL_CANDIDATE_BLOCKS_SETTING_KEY).maybeSingle();
    if (blocked.error) throw new Error("工作台模型候选状态暂不可读取");
    if (isWorkspaceModelCandidateBlocked(parseWorkspaceModelCandidateBlocks(blocked.data?.setting_value), input.modelId)) {
      throw new Error("该模型接口通信异常，修复后才能添加到业务页面");
    }
    const compatibility = evaluateWorkspaceModelCompatibility(input.kind, model, input.surface);
    if (!compatibility.compatible && !isVideoCatalogDisplaySurface(input.surface)) {
      throw new Error(compatibility.issues[0]?.message || "该模型与当前工作台能力不匹配");
    }
  }
  return {
    actorId: input.actorId,
    mutation: { action: "assign" as const, surface: input.surface, modelId: input.modelId, enabled: input.enabled },
    changeNote: `${input.surface} ${input.enabled ? "分配" : "移除"}模型 ${input.modelId}`,
  };
}

async function updateOrder(input: {
  actorId: string;
  kind: WorkspaceModelKind;
  surface: WorkspaceModelSurface;
  modelIds: string[];
}) {
  const surface = definition(input.surface);
  if (!surface || surface.kind !== input.kind) throw new Error("工作台与模型类型不匹配");
  if (input.modelIds.length === 0 || new Set(input.modelIds).size !== input.modelIds.length) throw new Error("排序列表无效");
  const db = getSupabaseAdminClient();
  const table = input.kind === "image" ? "cover_models" : "video_models";
  const result = await db.from(table).select(input.kind === "image"
    ? "id,name,model_name,provider,supports_image_input,is_active,is_hidden,sort_order"
    : "id,name,model_name,provider,protocol_type,duration_seconds,max_duration,supports_image_input,requires_image,is_active,is_hidden,sort_order,api_protocol_config")
    .in("id", input.modelIds);
  if (result.error || (result.data || []).length !== input.modelIds.length) throw new Error("排序模型读取不完整");
  if (input.kind === "video" && result.data?.some(isRetiredVideoWorkspaceModel)) {
    throw new Error("已退役视频模型不能加入工作台排序");
  }
  return {
    actorId: input.actorId,
    mutation: { action: "reorder" as const, surface: input.surface, orderedModelIds: input.modelIds },
    changeNote: `${input.surface} 模型排序`,
  };
}

export async function POST(request: NextRequest) {
  const authorization = await authorizeWorkspaceWrite(request);
  if (!authorization.ok) return authorization.response;
  try { sameOrigin(request); } catch {
    return NextResponse.json({ error: "请求来源无效" }, { status: 403, headers: noStoreHeaders });
  }
  const admin = authorization.actor;
  try {
    const body = record(await request.json());
    const action = String(body.action || "");
    const kind = String(body.kind || "") as WorkspaceModelKind;
    const surface = String(body.surface || "") as WorkspaceModelSurface;
    if (!definition(surface) || !["image", "video"].includes(kind)) {
      return NextResponse.json({ error: "工作台参数无效" }, { status: 400, headers: noStoreHeaders });
    }
    if (action === "assign" && (typeof body.enabled !== "boolean" || typeof body.modelId !== "string" || !body.modelId.trim())) {
      return NextResponse.json({ error: "请选择要操作的模型" }, { status: 400, headers: noStoreHeaders });
    }
    const command = action === "assign"
      ? await updateAssignment({ actorId: admin.userId, kind, surface, modelId: String(body.modelId || "").trim(), enabled: body.enabled === true })
      : action === "reorder"
        ? await updateOrder({ actorId: admin.userId, kind, surface, modelIds: Array.isArray(body.modelIds) ? body.modelIds.map(String).map((value) => value.trim()).filter(Boolean) : [] })
        : null;
    if (!command) return NextResponse.json({ error: "未知操作" }, { status: 400, headers: noStoreHeaders });
    if (body.applyImmediately === true) {
      const version = body.expectedVersion;
      if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) {
        return NextResponse.json({ error: "请重新读取模型列表后再试。" }, { status: 409, headers: noStoreHeaders });
      }
      await saveWorkspaceModelMutation(command, version);
      return NextResponse.json({ success: true, published: true }, { headers: noStoreHeaders });
    }
    const result = await stageLegacyWorkspaceMutation(command);
    return NextResponse.json({ success: true, staged: true, published: false, result }, { status: 202, headers: noStoreHeaders });
  } catch (error) {
    if (error instanceof PlatformConfigurationError && !["WORKSPACE_CHANGED", "WORKSPACE_LAST_MODEL", "WORKSPACE_INVALID"].includes(error.code)) {
      console.error("[WorkspaceModels/Admin] POST failed:", error.code);
      return NextResponse.json({ error: "保存未能确认，请核对当前模型列表。" }, { status: 409, headers: noStoreHeaders });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "工作台模型配置保存失败" }, { status: 409, headers: noStoreHeaders });
  }
}
