"use client";
import { relayTier } from "@/lib/suanlicheng-jimeng";
import { textRateWarnings } from "./admin/model-billing-change";
import { billableCacheReadRate, costMarkupFromMargin, marginFromCostMarkup, longContextFields, isLongContextPricing } from "@/lib/text-model-pricing";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import editor from "./admin/model-editor.module.css";
import { modelEndpointError, modelStationLabel } from "@/lib/model-endpoint";
import { useState, useEffect, useCallback, useRef } from "react";
import { TokenBillingPreview } from "./admin/token-billing-preview";
import { formatModelPrice, modelConnectionSummary } from "@/lib/model-connection-summary";
import { getVideoBillingUnit } from "@/lib/video-model-capabilities";
import { displayModelAvatar, MODEL_BRAND_OPTIONS } from "@/lib/model-brand";
import { ModelBadge } from "./model-badge";
import { LLM_PROVIDER_PRESETS, getLlmProviderPreset } from "@/lib/llm-provider-presets";
import { LLM_REASONING_EFFORTS } from "@/lib/llm-provider-contract";
import { imageModelExtraConfiguration, parseImageModelExtraConfiguration } from "@/lib/image-model-extra-configuration";

// ── 视频协议选项 ──
const VIDEO_PROTOCOLS = [
  { value: "suanlicheng_video", label: "渠道 E · 算力橙 MiniMax H3", desc: "先上传参考图，再提交并查询 H3 任务" },
  { value: "toapis_video", label: "渠道 D · ToAPIs 视频", desc: "按上游规格计费，提交和查询 /v1/videos/generations" },
  { value: "newapi_video", label: "New API 视频 · 含算力橙即梦", desc: "算力橙 Seedance 按秒型号使用 jimeng 分组，自动匹配分辨率与查询路径" },
  { value: "secure_skill_kling_video", label: "Secure Skill · Kling", desc: "POST /v1/videos；同密钥查询；参考图及混合参考" },
  { value: "secure_skill_doubao_seedance", label: "渠道 A · Seedance 官方 Token", desc: "POST /api/v3/contents/generations/tasks；分组 37 专用密钥；按最终 Token 用量结算" },
  { value: "secure_skill_seedance_video", label: "Secure Skill · Seedance 2.5", desc: "POST /v1/videos；同密钥轮询；图片/视频/音频混合参考" },
  { value: "gaorui_video", label: "渠道 C · 高瑞视频", desc: "POST /v1/videos → GET /v1/videos/{id}" },
  { value: "secure_skill_video", label: "Secure Skill · 原生视频 / MiniMax H3", desc: "POST /v1/videos → GET /v1/videos/{id}，支持 Magi-2" },
  { value: 'dashscope_wan_s2v', label: '阿里万相 · 照片说话', desc: '人像检测 → 照片与配音生成 → 原任务查询' },
  { value: 'dashscope_video_retalk', label: '阿里声动人像 · 视频改口型', desc: '源视频与新配音 → 原任务查询' },
  { value: 'volcengine_digital_human', label: '火山视觉 · 数字人', desc: 'AK/SK 签名；支持视频改口型和即梦 OmniHuman1.5 照片说话' },
  { value: "autodl_comfyui_workflow", label: "AutoDL官方 ComfyUI 工作流", desc: "按 workflow_id 精确映射输入；POST workflow → GET result/{task_id}" },
  { value: "autodl_comfyui_h3", label: "AutoDL托管渠道 · MiniMax H3", desc: "独立于其他 H3 中转渠道；POST workflow → GET result/{task_id}" },
  { value: "autodl_h3_selfhost", label: "AutoDL自租实例 · MiniMax H3", desc: "独立 Bearer 网关；POST /v1/video/generations → GET 同路径/{id}" },
  { value: "secure_skill_grok_video", label: "渠道A Grok 视频", desc: "POST /v1/videos -> GET /v1/videos/{id}" },
  { value: "secure_skill_flow_jobs", label: "渠道A Flow 视频", desc: "VEO / Omni：POST /v1/jobs → GET /v1/jobs/{id}" },
  { value: "secure_skill_wan3_video", label: "渠道A Wan3 视频", desc: "POST /v1/videos/generations → GET /v1/videos/tasks/{id}" },
  { value: "yunwu_video", label: "云雾视频统一格式", desc: "POST /v1/video/create → GET /v1/video/query" },
  { value: "grok_video", label: "Grok 视频（同步）", desc: "chat/completions 同步返回视频URL" },
  { value: "unified_video", label: "视频统一格式（异步）", desc: "chat/completions 异步返回 task_id" },
  { value: "kling_official", label: "可灵官方API", desc: "POST /kling/v1/videos/text2video → 轮询" },
  { value: "veo_newapi", label: "Veo NewAPI", desc: "POST /v1/videos → GET /v1/videos/{id}" },
  { value: "siliconflow_kling", label: "硅基流动 · 可灵", desc: "POST /v1/video/kling/generations" },
  { value: "siliconflow_vidu", label: "硅基流动 · Vidu", desc: "POST /v1/video/vidu/generations" },
  { value: "runway", label: "Runway", desc: "POST /v1/image_to_video" },
  { value: "openai_compatible", label: "OpenAI 兼容格式", desc: "标准 /v1/video/generations" },
];

const AUTODL_H3_ADMIN_NOTES = [
  "【内部渠道备注｜仅管理员可见】",
  "供应商：AutoDL.Art 托管 ComfyUI 工作流；工作流 ID：minimax_h3_image_audio_to_video_v2。",
  "计费口径：成本价字段填写默认 768p 的单秒成本 ¥0.07，不是 10 秒总成本；系统按实际提交时长结算。",
  "分档成本：480p ¥0.05/输出秒；768p ¥0.07/输出秒；1080p ¥0.11/输出秒。",
  "默认参数：10 秒、768p；允许 1–10 秒整数；仅 16:9/9:16；最多 9 张参考图 + 3 段参考音频。",
  "10 秒参考总成本：480p ¥0.50；768p ¥0.70；1080p ¥1.10。",
  "并发说明：允许多任务异步提交/排队，但平台未公开真实同时 RUNNING 数与 SLA，实测前不得承诺 2/3 路真并发。",
  "运维说明：上游不支持远程取消；提交后仍可能产生费用；成功结果短链需立即转存。",
  "密钥说明：数据库只保存 secret:// 引用；服务器从 AUTODL_COMFYUI_API_KEY 环境变量读取，本机开发才回退 Windows DPAPI 文件。禁止在备注或数据库中粘贴明文令牌。",
].join("\n");

const AUTODL_H3_SELFHOST_ADMIN_NOTES = [
  "【内部渠道备注｜仅管理员可见】",
  "渠道：AutoDL 自租 GPU 实例；与 AutoDL 托管 ComfyUI API 完全隔离。",
  "硬件型号不写入模型名称；实例换卡后必须先做单条 canary，再确认速度、显存和稳定性。",
  "模型：minimax-h3-turbo；Bearer 网关通过本机 SSH 回环隧道访问。",
  "原生时长：5/10/15 秒；分辨率档 480p；画幅 16:9/9:16/1:1。",
  "像素映射：864x480 / 480x864 / 768x768。无图走文生视频，有图才走图生视频。",
  "结果短链必须立即转存；不支持远程取消；不得运行一键付费探测。",
  "数据库只保存 secret://autodl-h3-selfhost，严禁复用托管 ComfyUI Token。",
  "当前仅限本地 V2.6 内测，不代表全国用户生产入口已获许可。",
].join("\n");

// ── 绘图模型供应商 ──
const DRAWING_PROVIDERS = [
  { value: "autodl_h3_selfhost", label: "AutoDL自租实例 · Qwen生图", defaultEndpoint: "http://127.0.0.1:16011/v1" },
  { value: "secure_skill", label: "渠道A", defaultEndpoint: "https://token.secure-skill.com/v1" },
  { value: "secure_skill_chat", label: "渠道A · Chat生图", defaultEndpoint: "https://token.secure-skill.com/v1" },
  { value: "vectorengine", label: "向量引擎", defaultEndpoint: "https://api.vectorengine.ai/" },
  { value: "zhipu", label: "智谱AI", defaultEndpoint: "https://open.bigmodel.cn/api/paas/" },
  { value: "siliconflow", label: "硅基流动", defaultEndpoint: "https://api.siliconflow.cn/" },
  { value: "openai", label: "OpenAI", defaultEndpoint: "https://api.openai.com/" },
  { value: "openai_compat", label: "OpenAI 兼容渠道", defaultEndpoint: "" },
  { value: "custom", label: "自定义", defaultEndpoint: "" },
];

const IMAGE_PROTOCOLS = [
  { value: "images_generations", label: "Images Generations", referenceTransport: "generations_url_array" },
  { value: "images_generations_async", label: "Images Generations 异步任务", referenceTransport: "generations_url_array" },
  { value: "images_edits", label: "Images Edits", referenceTransport: "edits_multipart_array" },
  { value: "chat_completions", label: "Chat Completions 生图", referenceTransport: "chat_inline_data" },
  { value: "google_generate_content", label: "Google generateContent 原生", referenceTransport: "chat_inline_data" },
] as const;

// ── 计费模式 ──
const BILLING_MODES = {
  drawing: [
    { value: "per_use", label: "按次收费（现金）", desc: "每次调用固定扣费，按售价/次收取" },
  ],
  text: [
    { value: "token", label: "关联 Token 计费", desc: "按输入/输出 Token 数量计费" },
  ],
  video: [
    { value: "per_use", label: "按生成收费（现金）", desc: "根据模型协议按次或按输出视频秒数结算" },
  ],
};

const TEXT_CONNECTION_PRESETS = LLM_PROVIDER_PRESETS;

// ── 深度思考选项 ──
const DEEP_THINKING_OPTIONS = [
  { value: 0, label: "不开启", desc: "普通对话模式" },
  { value: 1, label: "全局思考", desc: "推理模型思考后由对话模型回答" },
  { value: 2, label: "自带思考", desc: "模型自身推理（o1/R1/QwQ等）" },
];

// ── Switch 组件 ──
function Switch({ checked, onChange, color = "var(--primary)" }: { checked: boolean; onChange: (v: boolean) => void; color?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)}
      className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors"
      style={{ backgroundColor: checked ? color : "var(--border)" }}>
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-4" : "translate-x-0.5"}`} />
    </button>
  );
}

// ── Stepper 组件 ──
function Stepper({ value, onChange, min = 0, max = 9999, step = 1, unit }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string;
}) {
  return (
    <div className="flex items-center gap-0">
      <button type="button" onClick={() => onChange(Math.max(min, value - step))}
        className="w-8 h-8 flex items-center justify-center rounded-l-lg border border-r-0 border-[var(--border)] bg-[var(--background)] hover:bg-[var(--muted)]/30 text-[var(--foreground)] text-sm font-bold transition">−</button>
      <input type="number" value={value} onChange={e => onChange(Math.max(min, Math.min(max, parseInt(e.target.value) || min)))}
        className="w-16 h-8 text-center border-y border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-sm outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
      <button type="button" onClick={() => onChange(Math.min(max, value + step))}
        className="w-8 h-8 flex items-center justify-center rounded-r-lg border border-l-0 border-[var(--border)] bg-[var(--background)] hover:bg-[var(--muted)]/30 text-[var(--foreground)] text-sm font-bold transition">+</button>
      {unit && <span className="ml-2 text-xs text-[var(--muted-foreground)] shrink-0">{unit}</span>}
    </div>
  );
}

// ── RadioGroup 组件 ──
function RadioGroup<T extends string | number>({ options, value, onChange, color = "var(--primary)" }: {
  options: Array<{ value: T; label: string; desc?: string }>;
  value: T;
  onChange: (v: T) => void;
  color?: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(opt => (
        <button key={String(opt.value)} type="button" onClick={() => onChange(opt.value)}
          className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all border ${
            value === opt.value
              ? "text-white border-transparent shadow-sm"
              : "bg-[var(--background)] text-[var(--muted-foreground)] border-[var(--border)] hover:border-[var(--primary)]/40"
          }`}
          style={value === opt.value ? { backgroundColor: color } : undefined}>
          {opt.label}
        </button>
      ))}
    </div>
  );
}

// ── HelpTip 组件 ──
function HelpTip({ text }: { text: string }) {
  const [show, setShow] = useState(false);
  return (
    <span className="relative inline-flex ml-1">
      <button type="button" onClick={() => setShow(!show)} onBlur={() => setTimeout(() => setShow(false), 150)}
        className="w-4 h-4 rounded-full border border-[var(--border)] text-[var(--muted-foreground)] text-[10px] flex items-center justify-center hover:border-[var(--primary)] hover:text-[var(--primary)] transition cursor-help">?</button>
      {show && (
        <div className="absolute left-0 top-6 z-50 w-56 p-2.5 rounded-lg bg-[var(--popover)] border border-[var(--border)] shadow-xl text-xs text-[var(--foreground)] leading-relaxed">
          {text}
        </div>
      )}
    </span>
  );
}

interface UnifiedModelDialogProps {
  model: Record<string, unknown> | null;
  modelType: "drawing" | "text" | "video";
  initialDraft?: Record<string, unknown>;
  credentialSources?: Record<string, unknown>[];
  onSave: (model: Record<string, unknown>) => void;
  saving?: boolean;
  saveBlocked?: boolean;
  saveError?: string;
  onClose: () => void;
  token?: string;
}

type VideoDurationMode = "fixed" | "discrete" | "range";

const VIDEO_RESOLUTION_CHOICES = ["lite", "480p", "720p", "768p", "1080p", "2K", "4K"];

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asNumberMap(value: unknown): Record<string, number> {
  const source = asObject(value);
  return Object.fromEntries(
    Object.entries(source)
      .map(([key, raw]) => [key, Number(raw)] as const)
      .filter(([, amount]) => Number.isFinite(amount) && amount >= 0),
  );
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(item => String(item).trim()).filter(Boolean)
    : [];
}

function normalizeAdminResolution(value: string): string {
  const compact = value.trim().toLowerCase().replace(/\s+/g, "");
  if (compact === "lite") return "lite";
  if (compact === "2k" || compact === "1440p") return "2K";
  if (compact === "4k" || compact === "2160p") return "4K";
  return compact;
}

function normalizeResolutionPriceMap(value: unknown): Record<string, number> {
  return Object.fromEntries(
    Object.entries(asNumberMap(value)).map(([resolution, price]) => [normalizeAdminResolution(resolution), price]),
  );
}

function sameEditorValue(left: unknown, right: unknown): boolean {
  const stable = (value: unknown): unknown => Array.isArray(value) ? value.map(stable)
    : value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey)).map(([key, entry]) => [key, stable(entry)]))
      : value;
  return JSON.stringify(stable(left)) === JSON.stringify(stable(right));
}

/** Keep derived editor defaults out of an unchanged persisted video contract. */
export function preserveUnchangedVideoEditPayload(
  model: Record<string, unknown> | null,
  baseline: Record<string, unknown> | null,
  current: Record<string, unknown>,
  computed: Record<string, unknown>,
): Record<string, unknown> {
  if (!model?.id || !baseline || computed.model_type !== "video") return computed;
  const changed = (...keys: string[]) => keys.some(key => !sameEditorValue(baseline[key], current[key]));
  // An explicitly selected new protocol retains its existing preset mapping.
  if (changed("protocol_type")) return computed;
  const next = { ...computed };
  const original = asObject(model.api_protocol_config);
  const protocol = { ...asObject(current.api_protocol_config) };
  const generated = asObject(computed.api_protocol_config);
  const modeChanged = changed("duration_mode");
  const fixedDurationChanged = current.duration_mode === "fixed" && changed("duration_seconds");
  const discreteOptionsChanged = current.duration_mode === "discrete" && changed("duration_options_text");
  const apply = (key: string, explicit: boolean) => {
    if (!explicit) return;
    if (Object.prototype.hasOwnProperty.call(generated, key)) protocol[key] = generated[key];
    else delete protocol[key];
  };
  apply("supports_duration", modeChanged);
  apply("duration_options", modeChanged || fixedDurationChanged || discreteOptionsChanged);
  apply("min_duration", modeChanged || fixedDurationChanged || discreteOptionsChanged);
  apply("min_submit_duration", modeChanged || fixedDurationChanged || discreteOptionsChanged);
  apply("max_duration", modeChanged || fixedDurationChanged || discreteOptionsChanged || changed("max_duration"));
  apply("resolution_options", changed("resolution_options"));
  apply("default_resolution", changed("default_resolution"));
  apply("resolution", changed("default_resolution"));
  apply("resolution_cost_prices", changed("resolution_options", "resolution_cost_prices"));
  apply("resolution_prices", changed("resolution_options", "resolution_prices"));
  // Preserve omitted keys and their original representations when controls were untouched.
  next.api_protocol_config = sameEditorValue(protocol, original) ? original : protocol;
  for (const key of ["name", "model_name", "provider", "admin_notes", "icon_url", "api_endpoint", "api_key", "protocol_type", "duration_seconds", "supports_image_input", "requires_image", "is_active", "sort_order"]) {
    if (!changed(key)) delete next[key];
  }
  if (!modeChanged && !fixedDurationChanged && !discreteOptionsChanged && !changed("max_duration")) delete next.max_duration;
  if (!changed("cost_per_use", "default_resolution", "resolution_options", "resolution_prices")) {
    delete next.cost_per_use;
    delete next.price_per_use;
  }
  if (!changed("cost_price", "default_resolution", "resolution_options", "resolution_cost_prices")) delete next.cost_price;
  return next;
}

export default function UnifiedModelDialog({
  model, modelType, initialDraft, credentialSources = [], onSave, onClose, token, saving = false, saveBlocked = false, saveError = "",
}: UnifiedModelDialogProps) {
  const [mediaMarkup, setMediaMarkup] = useState("10");
  const [reuseSourceId, setReuseSourceId] = useState("");
  const [markupDraft, setMarkupDraft] = useState<string | null>(null);
  const isEdit = !!model?.id;
  const restoring = isEdit && (model?.is_active === false || model?.is_hidden === true
    || (model?.model_type === "text" && model.user_access === "hidden"));
  const apiKeyConfigured = model?.api_key_configured === true;
  const editBaseline = useRef<Record<string, unknown> | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarUploadError, setAvatarUploadError] = useState("");
  const [imageExtraRaw, setImageExtraRaw] = useState("{}");
  const [imageExtraValid, setImageExtraValid] = useState<Record<string, unknown>>({});
  const [imageExtraError, setImageExtraError] = useState("");
  useEffect(() => {
    const configuration = asObject(model?.api_protocol_config ?? initialDraft?.api_protocol_config);
    const raw = JSON.stringify(imageModelExtraConfiguration(configuration), null, 2);
    const parsed = parseImageModelExtraConfiguration(raw);
    setImageExtraRaw(raw);
    setImageExtraValid(parsed.ok ? parsed.value : {});
    setImageExtraError(parsed.ok ? "" : parsed.error);
  }, [model, modelType, initialDraft]);

  // ── 通用表单 ──
  const [form, setForm] = useState({
    name: "",
    model_name: "",
    model_type: modelType,
    // 计费
    billing_mode: BILLING_MODES[modelType][0].value as string,
    cost_per_use: "" as number | "",       // 未填写与明确0元分开
    cost_price: "" as number | "",
    // Token 计费
    token_billing_enabled: false,
    input_cost_per_million: "" as string,
    output_cost_per_million: "" as string,
    cached_cost_per_million: "" as string,
    profit_margin: String(marginFromCostMarkup(10)),
    token_rounding_unit: 0,
    // API
    api_endpoint: "",
    api_key: "",
    proxy_url: "",
    // 绘图专属
    provider: modelType === "text" ? "custom" : modelType === "video" ? "" : "vectorengine",
    supports_image_input: true,
    requires_image: false,
    // 视频专属
    protocol_type: modelType === "text" ? "openai_chat" : modelType === "drawing" ? "images_generations" : "",
    duration_seconds: 5,
    max_duration: 10,
    duration_mode: "fixed" as VideoDurationMode,
    duration_options_text: "",
    resolution_options: [] as string[],
    default_resolution: "",
    resolution_cost_prices: {} as Record<string, number>,
    resolution_prices: {} as Record<string, number>,
    api_protocol_config: {} as Record<string, unknown>,
    admin_notes: "",
    // 文案专属
    description: "",
    category: "通用",
    max_context_rounds: 0,
    max_context_tokens: 64000,
    max_reply_tokens: 0,
    timeout: 300,
    enable_web_search: false,
    deep_thinking_type: 0,
    deduct_deep_think: 1,
    temperature: "",
    response_format: "",
    user_access: "available",
    // 新增字段
    frequency_limit: 50,
    image_parsing: "none",
    file_parsing: "none",
    icon_url: "",
    // 通用
    is_active: true,
    sort_order: 0,
  });

  // ── 一键适配 ──
  const detectionEpoch = useRef(0);
  const [detecting, setDetecting] = useState(false);
  const [detectResult, setDetectResult] = useState<{
    success: boolean;
    protocolType: string;
    protocolName: string;
    modelName: string;
    apiEndpoint?: string;
    keyValid?: boolean | null;
    modelExists?: boolean | null;
    features: string[];
    error?: string;
    suggestion?: string;
    liveTest?: {
      tested: boolean;
      passed: boolean;
      mode: "sync" | "async" | "unknown";
      detail: string;
      responseTime?: number;
    };
  } | null>(null);

  useEffect(() => {
    if (model) {
      const mt = (model.model_type as string) || modelType;
      const protocolConfig = asObject(model.api_protocol_config);
      const durationOptions = asStringArray(protocolConfig.duration_options)
        .map(Number)
        .filter(value => Number.isFinite(value) && value > 0);
      const configuredDurationMode: VideoDurationMode = protocolConfig.supports_duration === false || durationOptions.length === 1
        ? "fixed"
        : durationOptions.length > 1
          ? "discrete"
          : "range";
      const resolutionOptions = asStringArray(protocolConfig.resolution_options).map(normalizeAdminResolution);
      const configuredDefaultResolution = normalizeAdminResolution(String(protocolConfig.default_resolution || protocolConfig.resolution || resolutionOptions[0] || ""));
      const editValues: typeof form = {
        model_type: mt as "drawing" | "text" | "video",
        name: (model.name as string) || "",
        model_name: (model.model_name as string) || "",
        billing_mode: mt === "text" ? "token" : ((model.billing_mode as string) || BILLING_MODES[mt as keyof typeof BILLING_MODES]?.[0]?.value || "per_use"),
        cost_per_use: model.cost_per_use != null ? Number(model.cost_per_use) : model.price_per_use != null ? Number(model.price_per_use) : "",
        cost_price: model.cost_price != null ? Number(model.cost_price) : "",
        token_billing_enabled: mt === "text" || model.token_billing_enabled === true,
        input_cost_per_million: model.input_cost_per_million != null ? String(model.input_cost_per_million) : "",
        output_cost_per_million: model.output_cost_per_million != null ? String(model.output_cost_per_million) : "",
        cached_cost_per_million: model.cached_cost_per_million != null ? String(model.cached_cost_per_million) : "",
        profit_margin: model.profit_margin != null ? String(model.profit_margin) : "",
        token_rounding_unit: Number(model.token_rounding_unit) || 0,
        api_endpoint: (model.api_endpoint as string) || "",
        api_key: "",
        proxy_url: (model.proxy_url as string) || "",
        provider: (model.provider as string) || "vectorengine",
        supports_image_input: model.supports_image_input !== false,
        requires_image: model.requires_image === true,
        protocol_type: (model.protocol_type as string) || "unified_video",
        duration_seconds: Number(model.duration_seconds) || 5,
        max_duration: Number(model.max_duration) || 10,
        duration_mode: configuredDurationMode,
        duration_options_text: durationOptions.join(", "),
        resolution_options: resolutionOptions,
        default_resolution: configuredDefaultResolution,
        resolution_cost_prices: normalizeResolutionPriceMap(protocolConfig.resolution_cost_prices),
        resolution_prices: normalizeResolutionPriceMap(protocolConfig.resolution_prices),
        api_protocol_config: protocolConfig,
        admin_notes: (model.admin_notes as string) || "",
        description: (model.description as string) || "",
        category: (model.category as string) || "通用",
        max_context_rounds: model.max_context_rounds != null ? Number(model.max_context_rounds) : 0,
        max_context_tokens: Number(model.max_context_tokens) || 0,
        max_reply_tokens: model.max_reply_tokens != null ? Number(model.max_reply_tokens) : 0,
        timeout: model.timeout != null ? Number(model.timeout) : 300,
        enable_web_search: model.enable_web_search === true,
        deep_thinking_type: model.deep_thinking_type != null ? Number(model.deep_thinking_type) : 0,
        deduct_deep_think: model.deduct_deep_think != null ? Number(model.deduct_deep_think) : 1,
        temperature: model.temperature != null ? String(model.temperature) : "",
        response_format: (model.response_format as string) || "",
        user_access: (model.user_access as string) || "available",
        frequency_limit: model.frequency_limit != null ? Number(model.frequency_limit) : 50,
        image_parsing: (model.image_parsing as string) || "none",
        file_parsing: (model.file_parsing as string) || "none",
        icon_url: (model.icon_url as string) || "",
        is_active: model.is_active !== false,
        sort_order: Number(model.sort_order) || 0,
      };
      setMarkupDraft(null);
      editBaseline.current = structuredClone(editValues);
      setForm(prev => ({ ...prev, ...editValues }));
    } else if (initialDraft) {
      setForm(prev => ({ ...prev, model_type: modelType,
        name: String(initialDraft.name || ""), model_name: String(initialDraft.model_name || ""),
        api_endpoint: String(initialDraft.api_endpoint || ""), api_key: "", provider: "", protocol_type: "",
        cost_price: "", cost_per_use: typeof initialDraft.cost_per_use === "number" ? initialDraft.cost_per_use : "",
      }));
    }
  }, [model, modelType, initialDraft]);

  useEffect(() => {
    detectionEpoch.current += 1;
    setDetectResult(null);
  }, [form.api_endpoint, form.api_key, form.model_name, form.protocol_type]);

  // 一键适配
  const editingModelId = isEdit && model?.id ? String(model.id) : undefined;
  const handleAutoDetect = useCallback(async () => {
    if (form.protocol_type === "autodl_h3_selfhost") {
      alert("AutoDL 自租 H3 禁止一键付费探测；请保存后使用模型列表中的“测试”按钮执行 GET /v1/models 无费用检查。");
      return;
    }
    if (!form.api_endpoint || (!form.api_key && !editingModelId) || !form.model_name) {
      alert("请先填写 API地址、密钥 和 模型名");
      return;
    }
    const invalid = modelEndpointError(form.api_endpoint);
    if (invalid) { alert(invalid); return; }
    const epoch = ++detectionEpoch.current;
    setDetecting(true);
    setDetectResult(null);
    try {
      const res = await fetch("/api/video/detect-protocol", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          api_endpoint: form.api_endpoint,
          api_key: form.api_key,
          model_name: form.model_name,
          model_id: editingModelId,
          provider: form.provider,
          protocol_type: form.protocol_type,
        }),
      });
      const data = await res.json();
      if (epoch !== detectionEpoch.current) return;
      setDetectResult({ success: false, protocolType: "", protocolName: "", modelName: form.model_name, features: [], ...data });
    } catch {
      if (epoch !== detectionEpoch.current) return;
      setDetectResult({ success: false, protocolType: "", protocolName: "", modelName: "", features: [], error: "网络请求失败" });
    } finally {
      setDetecting(false);
    }
  }, [editingModelId, form.api_endpoint, form.api_key, form.model_name, form.protocol_type, form.provider, token]);

  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isEdit || form.model_type !== "video") return;
    const tier = relayTier(form.api_endpoint.trim(), form.model_name.trim());
    if (!tier) return;
    setForm(current => ({
      ...current, protocol_type: tier.protocol, provider: tier.protocol,
      requires_image: tier.h3, supports_image_input: true,
      duration_mode: tier.h3 ? "fixed" : "discrete", duration_seconds: 10, max_duration: tier.max,
      duration_options_text: tier.h3 ? "10" : Array.from({ length: tier.max - 7 }, (_, i) => i + 8).join(", "),
      resolution_options: [tier.resolution], default_resolution: tier.resolution,
      api_protocol_config: { ...current.api_protocol_config, connection_group: tier.group,
        billing_unit: tier.unit, provider_billing_unit: tier.unit },
    }));
  }, [form.api_endpoint, form.model_name, form.model_type, isEdit]);

  const selectedProtocol = VIDEO_PROTOCOLS.find(p => p.value === form.protocol_type);
  const uploadModelAvatar = async (file?: File) => {
    if (!file || avatarUploading || saving) return;
    setAvatarUploadError("");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size <= 0 || file.size > 5 * 1024 * 1024) {
      setAvatarUploadError("请选择5MB以内的PNG、JPEG或WebP图片");
      return;
    }
    setAvatarUploading(true);
    try {
      const body = new FormData();
      body.append("file", file); body.append("category", "image"); body.append("source", "model-avatar-upload");
      const response = await fetch("/api/storage/upload", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body });
      const result = await response.json();
      if (!response.ok || !result.success || typeof result.file?.key !== "string") throw new Error("UPLOAD_FAILED");
      setForm(current => ({ ...current, icon_url: `/api/avatars?key=${encodeURIComponent(result.file.key)}` }));
    } catch { setAvatarUploadError("头像上传失败，请重试"); }
    finally { setAvatarUploading(false); }
  };
  const isAutoDLH3 = form.model_type === "video"
    && (form.protocol_type === "autodl_comfyui_h3" || form.protocol_type === "autodl_comfyui_workflow");
  const isAutoDLH3Selfhost = form.model_type === "video" && form.protocol_type === "autodl_h3_selfhost";
  const isProviderTokenBilling = form.model_type === "video"
    && form.api_protocol_config?.provider_billing_unit === "token";
  const videoPriceUnit = isProviderTokenBilling
    ? "元/百万Token"
    : isAutoDLH3 || (form.protocol_type === "secure_skill_video" && form.model_name.trim() === "magi-2") || getVideoBillingUnit(form) === "output_second"
      ? "元/输出秒"
      : "元/次";
  const connection = modelConnectionSummary(form.api_endpoint || form.proxy_url, form.api_protocol_config);
  const savedHost = modelConnectionSummary(String(model?.api_endpoint || model?.proxy_url || "")).host;
  const groupId = String(form.api_protocol_config.provider_group_id ?? form.api_protocol_config.group_id ?? "");
  const inheritedGroup = isEdit && savedHost && connection.host === savedHost && connection.group !== "分组待核对"
    ? (/^\d+$/.test(groupId) ? "G" + groupId : connection.group)
    : "";
  const profit = Number(form.cost_per_use) - Number(form.cost_price);
  const profitMargin = Number(form.cost_price) > 0 ? ((profit / Number(form.cost_price)) * 100).toFixed(1) : "—";
  const fillMediaSale = () => {
    if (form.cost_price === "" || !mediaMarkup.trim()) return;
    const markup = Number(mediaMarkup);
    if (!Number.isFinite(markup) || markup < 0 || form.cost_price < 0) return;
    setForm({ ...form, cost_per_use: Number((form.cost_price * (1 + markup / 100)).toFixed(8)) });
  };
  const setResolutionPrice = (key: "resolution_cost_prices" | "resolution_prices", resolution: string, raw: string) => {
    const prices = { ...form[key] };
    if (raw === "") delete prices[resolution];
    else prices[resolution] = Number(raw);
    setForm({ ...form, [key]: prices });
  };
  const liveTest = detectResult?.liveTest;
  const liveTestPassed = liveTest?.tested && liveTest.passed;
  const detectConfirmed = detectResult?.success === true && detectResult.keyValid === true && detectResult.modelExists === true;
  const detectRejected = detectResult?.keyValid === false || detectResult?.modelExists === false;

  // ── 对话模型的接口预设与 Token 售价预览 ──
  const normalizedTextEndpoint = (form.proxy_url || form.api_endpoint).trim().replace(/\/+$/, "");
  const selectedTextPreset = TEXT_CONNECTION_PRESETS.some(item => item.value === form.provider)
    ? form.provider
    : TEXT_CONNECTION_PRESETS.find(item =>
      item.value !== "custom" && item.endpoint.replace(/\/+$/, "") === normalizedTextEndpoint,
    )?.value || "custom";
  const calcInput = parseFloat(form.input_cost_per_million) || 0;
  const calcOutput = parseFloat(form.output_cost_per_million) || 0;
  const calcCached = parseFloat(form.cached_cost_per_million) || 0;
  const calcMargin = parseFloat(form.profit_margin) || 0;
  const inputSellPerMillion = calcMargin < 100 && calcInput > 0 ? calcInput / (1 - calcMargin / 100) : calcInput;
  const outputSellPerMillion = calcMargin < 100 && calcOutput > 0 ? calcOutput / (1 - calcMargin / 100) : calcOutput;
  const cachedSellPerMillion = billableCacheReadRate(inputSellPerMillion, calcMargin < 100 ? calcCached / (1 - calcMargin / 100) : calcCached);
  const displayedMarkup = markupDraft ?? (form.profit_margin !== "" && calcMargin < 100 ? String(Number(costMarkupFromMargin(calcMargin).toFixed(6))) : "");

  const inputCls = "w-full px-3 py-2.5 rounded-lg border bg-[var(--background)] text-[var(--foreground)] focus:ring-2 focus:ring-[var(--primary)] outline-none text-sm";
  const labelCls = "block text-sm font-medium mb-1.5";
  const typeLabels: Record<string, string> = { drawing: "绘图模型", text: "对话模型", video: "视频模型" };

  // ══════════════════════════════════════════════════════════
  // 渲染对话模型的表单（对标参考图 80% 相似度）
  // ══════════════════════════════════════════════════════════
  const renderTextModelForm = () => (
    <div className="space-y-5" data-text-model-simple-form>
      <section className="rounded-xl border border-[var(--border)] p-4 space-y-4">
        <div>
          <h3 className="font-bold">接入与模型</h3>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">选择已配置接口会自动填入正确的 API 基础地址和协议；密钥仍由当前渠道单独提供。</p>
        </div>

        <div>
          <label className={labelCls}>中转站接口 <span className="text-red-500">*</span></label>
          <select
            aria-label="中转站接口"
            value={selectedTextPreset}
            onChange={event => {
              const preset = getLlmProviderPreset(event.target.value);
              if (!preset) return;
              const endpoint = preset.endpoint || form.api_endpoint;
              const protocolConfig = { ...form.api_protocol_config };
              delete protocolConfig.output_token_field;
              setForm({
                ...form,
                provider: preset.value,
                protocol_type: preset.protocol,
                api_endpoint: endpoint,
                proxy_url: endpoint,
                api_protocol_config: {
                  ...protocolConfig,
                  provider: preset.provider,
                  protocol: preset.protocol,
                  auth_scheme: preset.authScheme,
                  thinking_strategy: "provider_default",
                  ...(preset.protocol === "anthropic_messages" ? { protocol_version: "2023-06-01", output_token_field: "max_tokens" } : {}),
                },
              });
            }}
            className={inputCls}
          >
            {TEXT_CONNECTION_PRESETS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </div>

        <div>
          <label className={labelCls}>接口协议 <span className="text-red-500">*</span></label>
          <select
            aria-label="对话模型接口协议"
            value={form.protocol_type}
            onChange={event => {
              const protocol = event.target.value;
              const protocolConfig = { ...form.api_protocol_config };
              delete protocolConfig.output_token_field;
              setForm({
                ...form,
                protocol_type: protocol,
                api_protocol_config: {
                  ...protocolConfig,
                  provider: getLlmProviderPreset(form.provider)?.provider || form.provider || "custom",
                  protocol,
                  auth_scheme: form.api_protocol_config.auth_scheme || "bearer",
                  ...(protocol === "anthropic_messages" ? { protocol_version: "2023-06-01", output_token_field: "max_tokens" } : {}),
                },
              });
            }}
            className={inputCls}
          >
            <option value="openai_chat">OpenAI Chat Completions</option>
            <option value="anthropic_messages">Anthropic Messages</option>
          </select>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">协议随当前模型保存，不会根据域名或模型名自动猜测。</p>
        </div>

        <div>
          <label className={labelCls}>输出上限字段名</label>
          {form.protocol_type === "anthropic_messages" ? <p className="text-sm text-[var(--muted-foreground)]">max_tokens（Anthropic 固定）</p> : <select
            aria-label="输出上限字段名" value={String(form.api_protocol_config.output_token_field || "")}
            onChange={event => {
              const protocolConfig = { ...form.api_protocol_config };
              if (event.target.value) protocolConfig.output_token_field = event.target.value;
              else delete protocolConfig.output_token_field;
              setForm({ ...form, api_protocol_config: protocolConfig });
            }} className={inputCls}>
            <option value="">自动兼容（保留已有规则）</option>
            <option value="max_tokens">max_tokens</option>
            <option value="max_completion_tokens">max_completion_tokens</option>
          </select>}
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">新增型号可按供应商协议显式选择，无需靠模型名称推断；切换接口协议后请重新确认。</p>
        </div>

        <div>
          <label className={labelCls}>认证方式</label>
          <select aria-label="对话模型认证方式" value={String(form.api_protocol_config.auth_scheme || "bearer")}
            onChange={event => setForm({ ...form, api_protocol_config: { ...form.api_protocol_config, auth_scheme: event.target.value } })} className={inputCls}>
            <option value="bearer">Authorization: Bearer</option>
            <option value="x-api-key">x-api-key</option>
          </select>
        </div>
        {form.protocol_type === "anthropic_messages" && <div>
          <label className={labelCls}>Anthropic API 版本</label>
          <input aria-label="Anthropic API 版本" value={String(form.api_protocol_config.protocol_version || "2023-06-01")}
            onChange={event => setForm({ ...form, api_protocol_config: { ...form.api_protocol_config, protocol_version: event.target.value } })} className={inputCls} />
        </div>}

        <div>
          <label className={labelCls}>API 基础地址 <span className="text-red-500">*</span></label>
          <input
            type="url"
            name="model-provider-endpoint"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label="接入站点 API 地址"
            value={form.proxy_url || form.api_endpoint}
            readOnly={selectedTextPreset !== "custom"}
            onChange={event => setForm({ ...form, proxy_url: event.target.value, api_endpoint: event.target.value })}
            placeholder="https://provider.example.com/v1"
            className={inputCls}
          />
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {selectedTextPreset === "custom" ? "自定义站点须填写其 API 基础地址，不要填写密钥管理页面地址。" : "该地址由所选接口协议自动维护。"}
          </p>
        </div>

        <div>
          <label className={labelCls}>API 密钥 <span className="text-red-500">*</span></label>
          <input
            name="model-provider-secret"
            autoComplete="new-password"
            spellCheck={false}
            aria-label="API 密钥"
            disabled={Boolean(reuseSourceId)}
            value={form.api_key}
            onChange={event => setForm({ ...form, api_key: event.target.value })}
            type="password"
            placeholder={apiKeyConfigured ? "已配置；留空保留原密钥" : "请填写当前渠道的模型密钥"}
            className={inputCls}
          />
          {apiKeyConfigured && <p className="mt-1 text-xs text-[var(--muted-foreground)]">原密钥不会返回浏览器；只有输入新值才会替换。</p>}
        </div>

        <div>
          <label className={labelCls}>供应商模型 ID <span className="text-red-500">*</span></label>
          <input
            aria-label="模型名称"
            value={form.model_name}
            onChange={event => {
              const nextModelName = event.target.value;
              setForm({
                ...form,
                model_name: nextModelName,
                name: !isEdit || !form.name ? nextModelName : form.name,
              });
            }}
            placeholder="填写中转站目录中的精确模型 ID"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>用户展示名称</label>
          <input aria-label="用户展示名称" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder="例如：Claude Opus 5.5" className={inputCls} />
        </div>
      </section>

      <section className="rounded-xl border border-[var(--border)] p-4 space-y-4" data-token-pricing>
        <div>
          <h3 className="font-bold">Token 成本与利润</h3>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">文案模型统一按实际 Token 用量结算。</p>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>输入成本 <span className="text-red-500">*</span></label>
            <input aria-label="输入成本" type="number" step="0.000001" min="0" value={form.input_cost_per_million}
              onChange={event => setForm({ ...form, input_cost_per_million: event.target.value })}
              placeholder="元/百万Token" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>输出成本 <span className="text-red-500">*</span></label>
            <input aria-label="输出成本" type="number" step="0.000001" min="0" value={form.output_cost_per_million}
              onChange={event => setForm({ ...form, output_cost_per_million: event.target.value })}
              placeholder="元/百万Token" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>缓存成本 <span className="text-red-500">*</span></label>
            <input aria-label="缓存成本" type="number" step="0.000001" min="0" value={form.cached_cost_per_million}
              onChange={event => setForm({ ...form, cached_cost_per_million: event.target.value })}
              placeholder="元/百万缓存命中 Token" className={inputCls} />
          </div>
          <label className={labelCls}>缓存写入成本
            <input aria-label="缓存写入成本" type="number" min="0" step="any" value={String(form.api_protocol_config.cache_write_cost_per_million ?? "")}
              onChange={event => setForm({ ...form, api_protocol_config: { ...form.api_protocol_config, cache_write_cost_per_million: event.target.value === "" ? undefined : Number(event.target.value) } })}
              placeholder="元/百万写入 Token，留空按输入价" className={inputCls} />
          </label>
        </div>

        {form.api_protocol_config.long_context_pricing != null && (
          <fieldset className="space-y-2 rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium">长上下文计费</legend>
            <p className="text-xs text-slate-500">总输入含缓存。达到起始量后，整次请求按下方成本和相同加价率计费。成本单位为元／百万 Token。</p>
            <div className="grid grid-cols-2 gap-3">
              {Object.entries(longContextFields).map(([key, label]) => {
                const tier = asObject(form.api_protocol_config.long_context_pricing);
                const threshold = key === "minPromptTokens";
                return <label key={key} className={labelCls + (threshold ? " col-span-2" : "")}>{label}{threshold ? "（Token）" : ""}
                  <input className={inputCls} type="number" aria-label={"长上下文" + label} min={threshold ? 1 : 0} step={threshold ? 1 : "any"}
                    value={String(tier[key] ?? "")} onChange={event => setForm({ ...form, api_protocol_config: {
                      ...form.api_protocol_config, long_context_pricing: { ...tier, [key]: event.target.value === "" ? "" : Number(event.target.value) },
                    } })} />
                </label>;
              })}
            </div>
            {!isLongContextPricing(form.api_protocol_config.long_context_pricing) && <p role="alert" className="text-xs text-red-600">请填全成本和正整数起始量，缓存读价不能超过输入价。</p>}
          </fieldset>
        )}

        <div>
          <label className={labelCls}>成本加价率 (%) <span className="text-red-500">*</span></label>
          <input aria-label="成本加价率" type="number" step="any" min="0" value={displayedMarkup}
            onChange={event => {
              const raw = event.target.value;
              const markup = Number(raw);
              setMarkupDraft(raw);
              setForm({ ...form, profit_margin: raw !== "" && Number.isFinite(markup) && markup >= 0 ? String(marginFromCostMarkup(markup)) : "" });
            }} className={inputCls} />
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">按进货成本加价。{displayedMarkup && <>每 100 元成本售价 {(100 + Number(displayedMarkup)).toLocaleString("zh-CN", { maximumFractionDigits: 4 })} 元，对应毛利率 {Number(calcMargin.toFixed(4))}%。</>}</p>
        </div>

        {[form.input_cost_per_million, form.output_cost_per_million, form.cached_cost_per_million, form.profit_margin].every(value => value !== "" && Number(value) >= 0) && (
          <div className="grid grid-cols-3 gap-3 rounded-lg bg-[var(--muted)]/20 p-3 text-xs">
            <div>输入售价：¥{inputSellPerMillion.toFixed(6)} / 百万Token</div>
            <div>输出售价：¥{outputSellPerMillion.toFixed(6)} / 百万Token</div>
            {form.api_protocol_config.cache_write_cost_per_million != null && <div>缓存写入售价：¥{(Number(form.api_protocol_config.cache_write_cost_per_million) / (1 - calcMargin / 100)).toFixed(6)} / 百万Token</div>}
            <div>缓存命中售价：¥{cachedSellPerMillion.toFixed(6)} / 百万Token{calcCached > calcInput && "（按输入价封顶）"}</div>
          </div>
        )}
        {textRateWarnings(form).map(message => (
          <p key={message} role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-900">{message}</p>
        ))}
        <TokenBillingPreview token={token} tier={form.api_protocol_config.long_context_pricing != null ? asObject(form.api_protocol_config.long_context_pricing) : undefined} writeRate={String(form.api_protocol_config.cache_write_cost_per_million ?? "")} rounding={form.token_rounding_unit} input={String(form.input_cost_per_million)} cache={String(form.cached_cost_per_million)} output={String(form.output_cost_per_million)} margin={String(form.profit_margin)} />
      </section>

      <section className="rounded-xl border border-[var(--border)] p-4 space-y-4">
        <div>
          <h3 className="font-bold">上下文与思考</h3>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">只配置模型实际支持的上下文长度和原生思考能力。</p>
        </div>

        <div>
          <label className={labelCls}>上下文长度(Token) <span className="text-red-500">*</span></label>
          <input aria-label="上下文长度" type="number" min="1" step="1" value={form.max_context_tokens}
            onChange={event => setForm({ ...form, max_context_tokens: parseInt(event.target.value) || 0 })}
            className={inputCls} />
        </div>

        <div>
          <label className={labelCls}>最大回复 Token <span className="text-red-500">*</span></label>
          <input aria-label="最大回复 Token" type="number" min="1" step="1" value={form.max_reply_tokens}
            onChange={event => setForm({ ...form, max_reply_tokens: Number(event.target.value) })} className={inputCls} />
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">按供应商确认的限制填写，不得超过上下文长度。</p>
        </div>
        <div>
          <label className={labelCls}>请求超时（秒） <span className="text-red-500">*</span></label>
          <input aria-label="请求超时（秒）" type="number" min="1" step="1" value={form.timeout}
            onChange={event => setForm({ ...form, timeout: Number(event.target.value) })} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>思考请求策略</label>
          {form.protocol_type === "anthropic_messages" && <label className="mb-2 flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
            <input type="checkbox" checked={form.api_protocol_config.supports_adaptive_thinking === true}
              onChange={event => setForm({ ...form, api_protocol_config: { ...form.api_protocol_config, supports_adaptive_thinking: event.target.checked, ...(event.target.checked ? {} : { thinking_strategy: "provider_default" }) } })} />
            供应商已确认此型号支持 Adaptive 思考
          </label>}
          {form.protocol_type === "anthropic_messages" && form.api_protocol_config.supports_adaptive_thinking === true &&
            <label className="mb-2 flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
              <input type="checkbox" checked={form.api_protocol_config.supports_thinking_summary === true}
                onChange={event => setForm({ ...form, api_protocol_config: {
                  ...form.api_protocol_config, supports_thinking_summary: event.target.checked,
                  ...(!event.target.checked && form.api_protocol_config.thinking_strategy === "adaptive_summarized" ? { thinking_strategy: "provider_default" } : {}),
                } })} />
              已验证此通道返回思考摘要
            </label>}
          <select aria-label="思考请求策略" value={String(form.api_protocol_config.thinking_strategy || "provider_default")}
            onChange={event => setForm({ ...form, api_protocol_config: { ...form.api_protocol_config, thinking_strategy: event.target.value } })} className={inputCls}>
            <option value="provider_default">供应商默认（不强行关闭推理）</option>
            <option value="adaptive_low" disabled={form.protocol_type !== "anthropic_messages" || form.api_protocol_config.supports_adaptive_thinking !== true}>Adaptive + Low（已确认支持时可选）</option>
            <option value="adaptive_summarized" disabled={form.protocol_type !== "anthropic_messages" || form.api_protocol_config.supports_adaptive_thinking !== true || form.api_protocol_config.supports_thinking_summary !== true}>开启时请求思考摘要</option>
            {form.protocol_type === "openai_chat" && <option value="thinking_type">思考开关（thinking.type）</option>}
            {form.protocol_type === "openai_chat" && <option value="reasoning_effort">推理档位（reasoning_effort）</option>}
          </select>
          {form.protocol_type === "openai_chat" && form.api_protocol_config.thinking_strategy === "reasoning_effort" && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(["thinking_effort_on", "thinking_effort_off"] as const).map((key) => {
                const label = key === "thinking_effort_on" ? "开启时的推理档位" : "关闭时的推理档位";
                return <label key={key} className={labelCls}>{label}
                  <select value={String(form.api_protocol_config[key] || "")}
                    onChange={event => setForm({ ...form, api_protocol_config: { ...form.api_protocol_config, [key]: event.target.value } })}
                    className={inputCls}>
                    <option value="">选择通道支持的档位</option>
                    {LLM_REASONING_EFFORTS.map(value => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>;
              })}
            </div>
          )}
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">原生思考能力与请求策略分别保存；“不开启”不会向不支持关闭推理的模型发送 disabled。</p>
        </div>
        <div>
          <label className={labelCls}>深度思考</label>
          <RadioGroup
            options={DEEP_THINKING_OPTIONS.filter(option => option.value !== 1)}
            value={form.deep_thinking_type === 2 ? 2 : 0}
            onChange={value => setForm({ ...form, deep_thinking_type: value, deduct_deep_think: 1 })}
            color="var(--primary)"
          />
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">只有中转站明确支持该模型原生推理时才选择“自带思考”。</p>
        </div>
      </section>
    </div>
  );
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={editor.overlay} />
        <Dialog.Content className={editor.drawer} data-slot="sheet-content" data-model-editor={form.model_type}
          aria-describedby={undefined}
          onInteractOutside={event => event.preventDefault()}
          onEscapeKeyDown={event => { if (saving) event.preventDefault(); }}
          onOpenAutoFocus={event => {
            event.preventDefault();
            returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            (event.target as HTMLElement).focus({ preventScroll: true });
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            returnFocus.current?.focus({ preventScroll: true });
          }}>
          <header className={editor.header}>
            <Dialog.Title className={editor.title}>{restoring ? "重新接入" : isEdit ? "编辑" : "添加"}{typeLabels[form.model_type]}</Dialog.Title>
            <Dialog.Close aria-label="关闭模型设置" disabled={saving}><X size={18} aria-hidden /></Dialog.Close>
          </header>

          <div className={editor.body}>
          {!isEdit && form.model_type === "video" && (
            <p className="text-sm text-[var(--muted-foreground)]">每个视频型号使用独立密钥，请确认密钥所属分组与型号一致。</p>
          )}
          {!isEdit && form.model_type !== "video" && credentialSources.length > 0 && (
            <label className="grid gap-1.5 text-sm font-medium">
              渠道凭据
              <select value={reuseSourceId} aria-label="渠道凭据来源" className={inputCls} onChange={event => {
                const id = event.target.value;
                setReuseSourceId(id);
                const source = credentialSources.find(item => item.credential_source === id);
                if (!source) return;
                const endpoint = String(source.api_endpoint || "");
                const provider = String(source.provider || "");
                const protocol = String(source.protocol_type || "");
                const config = asObject(source.api_protocol_config);
                setForm(current => ({
                  ...current, api_key: "", api_endpoint: endpoint, proxy_url: endpoint,
                  provider, protocol_type: protocol, api_protocol_config: { ...current.api_protocol_config,
                    provider, protocol, auth_scheme: config.auth_scheme || "bearer",
                    ...(config.connection_group ? { connection_group: config.connection_group } : {}),
                  },
                }));
              }}>
                <option value="">输入新密钥</option>
                {credentialSources.map(source => <option key={String(source.credential_source)} value={String(source.credential_source)}>{String(source.name)} · {String(source.protocol_type)}</option>)}
              </select>
              {reuseSourceId && <span className="text-xs font-normal text-[var(--muted-foreground)]">沿用所选凭据与接口，请按新模型文档填写能力和成本。</span>}
            </label>
          )}
          {(form.model_type !== "text" || connection.kind === "relay") && <div data-connection-summary className="rounded-xl border p-3 text-sm space-y-2">
            <h3>{connection.label} · {connection.provider}</h3>
            <p className="text-xs text-[var(--muted-foreground)]">更换接入站点时，请填写新站点的密钥。</p>
            {(form.model_type === "video" || form.model_type === "text") && connection.kind === "relay" && <label className="block text-xs">渠道分组
              <input aria-label="渠道分组" autoComplete="off" value={String(form.api_protocol_config.connection_group || "")} onChange={e => setForm(prev => ({ ...prev, api_protocol_config: { ...prev.api_protocol_config, connection_group: e.target.value } }))} placeholder={inheritedGroup ? "当前分组 · " + inheritedGroup : "填写密钥所属的分组"} className={inputCls} />
            </label>}
          </div>}
          {/* ═══ 对话模型：使用新布局 ═══ */}
          {form.model_type === "text" && renderTextModelForm()}

          {/* ══════════════════════════════════════════════
              绘图/视频模型：保留原有布局
          ══════════════════════════════════════════════ */}
          {form.model_type !== "text" && (
            <>
              {/* 一、用户可见信息 */}
              <div className={editor.group}>
                <h3>基本信息</h3>
                {form.model_type === "video" && (
                  <div className="flex items-start gap-3" data-model-avatar-editor>
                    <ModelBadge catalog name={form.name} avatarUrl={form.icon_url} identity={[form.model_name]} />
                    <div className="min-w-0 flex-1 space-y-2">
                      <label className={labelCls}>模型头像</label>
                      <input aria-label="模型头像地址" value={form.icon_url} onChange={event => setForm({ ...form, icon_url: event.target.value })} placeholder="留空自动匹配品牌头像" className={inputCls} />
                      <details className={editor.brands}>
                        <summary>选择已有品牌头像</summary>
                        <fieldset disabled={saving || avatarUploading} aria-label="品牌头像">
                        <div className="grid grid-cols-5 gap-2">
                          {MODEL_BRAND_OPTIONS.map(option => (
                            <button key={option.key} type="button" aria-label={`使用${option.label}头像`}
                              aria-pressed={displayModelAvatar(form.icon_url) === option.asset} data-model-brand-option={option.key}
                              onClick={() => setForm(current => ({ ...current, icon_url: option.asset }))}
                              className={`flex min-w-0 flex-col items-center gap-1 rounded-lg border px-2 py-2 text-center text-xs transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] disabled:opacity-40 ${displayModelAvatar(form.icon_url) === option.asset ? "border-[var(--primary)] bg-[var(--primary)]/10" : "border-[var(--border)] hover:bg-[var(--muted)]/40"}`}>
                              <img src={option.asset} alt="" className="h-7 w-7 shrink-0 rounded-md object-contain" />
                              <span className="max-w-full break-words">{option.label}</span>
                            </button>
                          ))}
                        </div>
                        </fieldset>
                      </details>
                      <div className="flex items-center gap-3">
                        <label className="cursor-pointer text-sm text-[var(--primary)]">
                          {avatarUploading ? "正在上传…" : "上传模型头像"}
                          <input aria-label="上传模型头像" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={saving || avatarUploading} onChange={event => { void uploadModelAvatar(event.target.files?.[0]); event.target.value = ""; }} />
                        </label>
                        <button type="button" onClick={() => setForm({ ...form, icon_url: "" })} disabled={saving || avatarUploading || !form.icon_url} className="text-sm text-[var(--muted-foreground)] disabled:opacity-40">清除头像</button>
                      </div>
                      {avatarUploadError && <p role="alert" className="text-xs text-red-500">{avatarUploadError}</p>}
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className={form.model_type === "video" ? "sm:col-span-2" : undefined}>
                    <label className={labelCls}>模型名称 *</label>
                    <input aria-label="用户展示名称" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
                      placeholder={form.model_type === "drawing" ? "如：豆包 SeeDream 5.0" : "如：Sora、可灵V2大师版"}
                      className={inputCls} />
                    <p className="text-xs text-[var(--muted-foreground)] mt-1">展示给用户看的名称</p>
                  </div>
                  {form.model_type === "drawing" && (
                    <div className="space-y-3">
                      <div>
                      <label className={labelCls}>供应商</label>
                      <select value={form.provider} onChange={e => {
                        const p = DRAWING_PROVIDERS.find(d => d.value === e.target.value);
                        if (e.target.value === "autodl_h3_selfhost") {
                          setForm({
                            ...form,
                            provider: e.target.value,
                            name: form.name || "Qwen Image 2512 高清（AutoDL自租）",
                            model_name: "qwen-image-2512-hq",
                            api_endpoint: p?.defaultEndpoint || form.api_endpoint,
                            api_key: "secret://autodl-h3-selfhost",
                            supports_image_input: false,
                          });
                        } else {
                          setForm({ ...form, provider: e.target.value, api_endpoint: p?.defaultEndpoint || form.api_endpoint });
                        }
                      }} className={inputCls}>
                        {DRAWING_PROVIDERS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                      </select>
                      </div>
                      <div>
                        <label className={labelCls}>接口协议 *</label>
                        <select value={form.protocol_type} onChange={e => {
                          const protocol = e.target.value;
                          const preset = IMAGE_PROTOCOLS.find(item => item.value === protocol);
                          setForm({
                            ...form,
                            protocol_type: protocol,
                            api_protocol_config: {
                              ...form.api_protocol_config,
                              protocol,
                              reference_transport: preset?.referenceTransport || "none",
                            },
                          });
                        }} className={inputCls}>
                          {!IMAGE_PROTOCOLS.some(item => item.value === form.protocol_type) && form.protocol_type && <option value={form.protocol_type}>{form.protocol_type}（当前配置）</option>}
                          {IMAGE_PROTOCOLS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                        <p className="mt-1 text-xs text-[var(--muted-foreground)]">每个生图模型独立绑定请求协议；保存后不会按站点或模型名改道。</p>
                      </div>
                    </div>
                  )}

                </div>
              </div>

              {/* 二、计费配置 */}
              <div className={editor.group}>
                <h3>计费配置</h3>
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className={labelCls}>售价({videoPriceUnit})</label>
                      <input aria-label="售价" type="number" step="any" min="0" value={form.cost_per_use}
                        onChange={e => { const v = parseFloat(e.target.value); setForm({ ...form, cost_per_use: isNaN(v) ? "" : v }) }}
                        className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>成本价({videoPriceUnit})</label>
                      <input aria-label="成本价" type="number" step="any" min="0" value={form.cost_price}
                        onChange={e => { const v = parseFloat(e.target.value); setForm({ ...form, cost_price: isNaN(v) ? "" : v }) }}
                        className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>成本加价率</label>
                      <input type="text" value={profitMargin === "—" ? "成本未设置" : `${profitMargin}%`} readOnly
                        className={`${inputCls} opacity-70`} />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <label>按成本加价 (%) <input aria-label="基础售价加价率" type="number" min="0" step="any" className="w-20 rounded border px-2 py-1" value={mediaMarkup} onChange={e => setMediaMarkup(e.target.value)} /></label>
                    <button type="button" onClick={fillMediaSale} disabled={form.cost_price === "" || !mediaMarkup.trim() || Number(mediaMarkup) < 0} className="text-[var(--primary)] font-semibold disabled:opacity-50">填入基础售价</button>
                  </div>
                  {Number(form.cost_per_use) > 0 && Number(form.cost_price) > 0 && (
                    <div className={editor.profit}>
                      <span className="text-[var(--muted-foreground)]">{isProviderTokenBilling ? "每百万Token利润" : videoPriceUnit.includes("输出秒") ? "每输出秒利润" : "单次利润"}</span>
                      <span className="font-semibold">
                        {formatModelPrice(profit)} {videoPriceUnit}
                        <span className="ml-2 text-[var(--muted-foreground)] font-normal">
                          （成本加价 {profitMargin}%）
                        </span>
                      </span>
                    </div>
                  )}
                  <p className="text-xs text-[var(--muted-foreground)]">多规格模型按各档位计费，请分别核对成本与售价。</p>
                </div>
              </div>

              {/* 三、API 连接配置 */}
              <div className={editor.group}>
                <h3>接入站点与密钥</h3>
                <div className="space-y-3">
                  <div>
                    <label className={labelCls}>模型 ID *</label>
                    <input aria-label="模型 ID" value={form.model_name} onChange={e => setForm({ ...form, model_name: e.target.value })}
                      placeholder={form.model_type === "drawing" ? "如：doubao-seedream-5-0" : "如：grok-video-3、veo3.1-fast"}
                      className={inputCls} />
                  </div>
                  {form.model_type === "video" && (
                    <div>
                      <label className={labelCls}>渠道标识 *</label>
                      <input aria-label="渠道标识" value={form.provider} onChange={e => setForm({ ...form, provider: e.target.value.trim() })}
                        placeholder="例如：secure_skill、lconai、official"
                        className={inputCls} />
                      <p className="mt-1 text-xs text-[var(--muted-foreground)]">渠道与协议分别保存；同一渠道下的不同模型可选择不同协议。</p>
                    </div>
                  )}
                  <div>
                    <label className={labelCls}>接入站点 API 地址 *</label>
                    <input type="url" name="model-provider-endpoint" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label="接入站点 API 地址" value={form.api_endpoint} onChange={e => setForm({ ...form, api_endpoint: e.target.value })}
                      placeholder="https://你的中转站/v1/"
                      className={inputCls} />
                  </div>
                  <p className="text-xs text-[var(--muted-foreground)]">{modelStationLabel(form.api_endpoint)}。同一站点可有不同令牌分组，请使用对应分组的密钥。</p>
                  {form.api_endpoint && modelEndpointError(form.api_endpoint) && <p role="alert" className="text-xs text-red-500">{modelEndpointError(form.api_endpoint)}</p>}
                  <div>
                    <label className={labelCls}>API 密钥 *</label>
                    <input name="model-provider-secret" autoComplete="new-password" spellCheck={false} aria-label="API 密钥" disabled={Boolean(reuseSourceId)} value={form.api_key} onChange={e => setForm({ ...form, api_key: e.target.value })}
                      type="password" placeholder={apiKeyConfigured ? "已配置；留空保留原密钥" : "sk-xxxxxxxx"}
                      className={inputCls} />
                    {apiKeyConfigured && <p className="text-xs text-[var(--muted-foreground)] mt-1">留空保留原密钥。</p>}
                  </div>

                  {/* 视频专属: 一键适配 */}
                  {form.model_type === "video" && (
                    <>
                      <div className="flex items-center gap-3">
                        <button onClick={handleAutoDetect}
                          disabled={isAutoDLH3Selfhost || detecting || !form.api_endpoint || (!form.api_key && !editingModelId) || !form.model_name}
                          className={editor.check}>
                          {detecting ? (
                            <>
                              <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                              </svg>
                              正在检查配置...
                            </>
                          ) : (
                            <>
                              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M13 10V3L4 14h7v7l9-11h-7z" />
                              </svg>
                              检查配置
                            </>
                          )}
                        </button>
                        <span className="text-xs text-[var(--muted-foreground)]">
                          {isAutoDLH3Selfhost ? "自租 H3 仅允许保存后执行 GET /v1/models 无费用测试" : "读取模型目录，不生成、不保存"}
                        </span>
                      </div>
                      {detectConfirmed && detectResult && <button type="button" className="text-sm text-[var(--primary)] underline" onClick={() => {
                        setForm(prev => ({ ...prev, protocol_type: detectResult.protocolType }));
                      }}>使用协议建议（保存后生效）</button>}
                      {detectResult && (
                        <div className={`rounded-xl border-2 overflow-hidden ${
                          detectConfirmed ? "border-yellow-500" : detectRejected ? "border-red-500" : "border-[var(--border)]"
                        }`}>
                          <div className={`px-4 py-3 flex items-center gap-3 ${
                            detectConfirmed ? "bg-yellow-500 text-white" : detectRejected ? "bg-red-500 text-white" : "bg-[var(--muted)] text-[var(--foreground)]"
                          }`}>
                            <span className="text-2xl">{detectConfirmed ? "⚠" : detectRejected ? "✗" : "?"}</span>
                            <div className="flex-1">
                              <p className="font-black text-base">
                                {detectConfirmed ? `配置检查通过：${detectResult.protocolName}`
                                  : detectRejected ? `配置检查未通过：${detectResult.error || "目录或认证已明确拒绝"}`
                                    : `配置未确认：${detectResult.error || "暂时无法核实"}`}
                              </p>
                            </div>
                          </div>
                          <div className="p-4 bg-[var(--background)] space-y-2">
                            {liveTest && liveTest.tested && (
                              <div className={`rounded-lg p-3 text-sm ${liveTestPassed ? "bg-green-500/10 text-green-700 dark:text-green-400" : "bg-red-500/10 text-red-700 dark:text-red-400"}`}>
                                <p className="font-bold mb-1">{liveTestPassed ? "端到端验证结果" : "验证失败原因"}</p>
                                <p className="text-xs">{liveTest.detail}</p>
                              </div>
                            )}
                            {(detectResult.features || []).length > 0 && (
                              <div className="space-y-1">
                                {detectResult.features.map((f, i) => (
                                  <p key={i} className="text-xs text-[var(--muted-foreground)] flex items-start gap-1.5">
                                    <span className="mt-0.5 shrink-0">•</span><span>{f}</span>
                                  </p>
                                ))}
                              </div>
                            )}
                            {detectResult.suggestion && (
                              <div className="bg-orange-500/10 rounded-lg p-3 text-xs text-orange-600 dark:text-orange-400">
                                <span className="font-bold">排查建议：</span> {detectResult.suggestion}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {/* 视频专属: 协议选择 */}
                  {form.model_type === "video" && (
                    <details className="rounded-lg border border-[var(--border)] p-3">
                      <summary className="cursor-pointer text-sm font-semibold">高级：接口协议与预设</summary>
                      <p className="text-xs text-[var(--muted-foreground)] my-2">协议决定请求格式；同一渠道的不同模型可能使用不同协议。</p>
                      <label className={labelCls}>接口协议</label>
                      <select aria-label="视频模型接口协议" value={form.protocol_type} onChange={e => {
                        const protocolType = e.target.value;
                        if (protocolType === "autodl_comfyui_workflow") {
                          setForm({
                            ...form,
                            protocol_type: protocolType,
                            name: form.name || "MiniMax H3 · AutoDL官方多图参考",
                            model_name: "minimax_h3_lightx2v_v5",
                            api_endpoint: "https://www.autodl.art/api/v1",
                            api_key: "secret://autodl-comfyui",
                            provider: protocolType,
                            duration_mode: "range",
                            duration_seconds: 5,
                            max_duration: 10,
                            supports_image_input: true,
                            requires_image: true,
                            resolution_options: ["480p", "768p", "1080p"],
                            default_resolution: "768p",
                            resolution_cost_prices: { "480p": 0.01, "768p": 0.01, "1080p": 0.10 },
                            resolution_prices: { "480p": 0.01, "768p": 0.01, "1080p": 0.10 },
                            cost_price: 0.01,
                            cost_per_use: 0.01,
                            api_protocol_config: {
                              ...form.api_protocol_config,
                              workflow_id: "minimax_h3_lightx2v_v5",
                              workflow_input_mode: "multi_image",
                              supports_prompt: true,
                              required_reference_images: 1,
                              required_reference_audios: 0,
                              duration_step: 1,
                              default_duration: 5,
                              billing_unit: "output_second",
                              aspect_ratios: ["16:9", "9:16", "1:1"],
                              max_reference_images: 9,
                              max_reference_audios: 0,
                              supports_audio_input: false,
                              auto_generate_reference: false,
                              workspace_surfaces: ["ai-video", "storyboard"],
                              persist_result_immediately: true,
                              supports_remote_cancel: false,
                            },
                          });
                        } else if (protocolType === "autodl_comfyui_h3") {
                          setForm({
                            ...form,
                            protocol_type: protocolType,
                            name: form.name || "MiniMax H3 · AutoDL托管渠道（多图多音频）",
                            model_name: "minimax_h3_image_audio_to_video_v2",
                            api_endpoint: "https://www.autodl.art/api/v1",
                            provider: "autodl",
                            duration_mode: "range",
                            duration_seconds: 10,
                            max_duration: 10,
                            supports_image_input: true,
                            resolution_options: ["480p", "768p", "1080p"],
                            default_resolution: "768p",
                            resolution_cost_prices: { "480p": 0.05, "768p": 0.07, "1080p": 0.11 },
                            resolution_prices: { "480p": 0.05, "768p": 0.07, "1080p": 0.11 },
                            cost_price: 0.07,
                            cost_per_use: 0.07,
                            admin_notes: form.admin_notes || AUTODL_H3_ADMIN_NOTES,
                            api_protocol_config: {
                              ...form.api_protocol_config,
                              workflow_id: "minimax_h3_image_audio_to_video_v2",
                              duration_step: 1,
                              default_duration: 10,
                              billing_unit: "output_second",
                              aspect_ratios: ["16:9", "9:16"],
                              max_reference_images: 9,
                              max_reference_audios: 3,
                              supports_audio_input: true,
                              workspace_surfaces: ["ai-video", "storyboard"],
                              persist_result_immediately: true,
                              supports_remote_cancel: false,
                            },
                          });
                        } else if (protocolType === "autodl_h3_selfhost") {
                          setForm({
                            ...form,
                            protocol_type: protocolType,
                            name: form.name || "MiniMax H3 加速版（AutoDL自租）",
                            model_name: "minimax-h3-turbo",
                            api_endpoint: "http://127.0.0.1:16011/v1/video/generations",
                            api_key: "secret://autodl-h3-selfhost",
                            provider: "autodl_h3_selfhost",
                            duration_mode: "discrete",
                            duration_options_text: "5, 10, 15",
                            duration_seconds: 10,
                            max_duration: 15,
                            supports_image_input: true,
                            resolution_options: ["480p"],
                            default_resolution: "480p",
                            resolution_cost_prices: { "480p": 0 },
                            resolution_prices: { "480p": 0 },
                            cost_price: 0,
                            cost_per_use: 0,
                            admin_notes: form.admin_notes || AUTODL_H3_SELFHOST_ADMIN_NOTES,
                            api_protocol_config: {
                              ...form.api_protocol_config,
                              supports_duration: true,
                              duration_options: [5, 10, 15],
                              min_duration: 5,
                              max_duration: 15,
                              min_submit_duration: 5,
                              duration_step: 5,
                              default_duration: 10,
                              exact_duration_only: true,
                              resolution_options: ["480p"],
                              default_resolution: "480p",
                              resolution: "480p",
                              aspect_ratios: ["16:9", "9:16", "1:1"],
                              pixel_size_by_aspect_ratio: { "16:9": "864x480", "9:16": "480x864", "1:1": "768x768" },
                              auto_generate_reference: false,
                              persist_result_immediately: true,
                              supports_remote_cancel: false,
                              billing_unit: "per_use",
                              workspace_surfaces: ["ai-video"],
                            },
                          });
                        } else {
                          setForm({ ...form, protocol_type: protocolType });
                        }
                      }} className={inputCls}>
                        <option value="">请选择已核对的协议</option>
                        {form.protocol_type && !VIDEO_PROTOCOLS.some(p => p.value === form.protocol_type) && <option value={form.protocol_type}>{form.protocol_type}（当前配置）</option>}
                        {VIDEO_PROTOCOLS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                      </select>
                      {selectedProtocol && (
                        <p className="text-xs text-[var(--muted-foreground)] mt-1.5 flex items-center gap-1">
                          <span className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--primary)]" />
                          {selectedProtocol.desc}
                        </p>
                      )}
                    </details>
                  )}
                </div>
              </div>

              {/* 四、视频模型专属: 参数配置 */}
              {form.model_type === "video" && (
                <details className={editor.group}>
                  <summary>视频参数与分辨率定价</summary>
                  <div className="grid grid-cols-4 gap-4">
                    <div>
                      <label className={labelCls}>时长能力</label>
                      <select value={form.duration_mode}
                        onChange={e => setForm({ ...form, duration_mode: e.target.value as VideoDurationMode })}
                        className={inputCls}>
                        <option value="fixed">固定时长</option>
                        <option value="discrete">多个固定档位</option>
                        <option value="range">连续范围</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>默认时长(秒)</label>
                      <input type="number" min="1" value={form.duration_seconds}
                        onChange={e => {
                          const duration = parseInt(e.target.value) || 5;
                          setForm({ ...form, duration_seconds: duration, max_duration: form.duration_mode === "fixed" ? duration : form.max_duration });
                        }} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>最大时长(秒)</label>
                      <input type="number" min="1" value={form.duration_mode === "fixed" ? form.duration_seconds : form.max_duration}
                        disabled={form.duration_mode === "fixed"}
                        onChange={e => setForm({ ...form, max_duration: parseInt(e.target.value) || 10 })} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>排序权重</label>
                      <input type="number" min="0" value={form.sort_order}
                        onChange={e => setForm({ ...form, sort_order: parseInt(e.target.value) || 0 })} className={inputCls} />
                    </div>
                  </div>
                  <div className="mt-4 flex items-center gap-5">
                    <label className="flex items-center gap-1.5 cursor-pointer text-sm">
                      <input type="checkbox" checked={form.supports_image_input}
                        onChange={e => setForm({ ...form, supports_image_input: e.target.checked, requires_image: e.target.checked ? form.requires_image : false })}
                        className="w-4 h-4 rounded accent-[var(--primary)]" />
                      图生视频
                    </label>
                    <label className={`flex items-center gap-1.5 text-sm ${form.supports_image_input ? "cursor-pointer" : "opacity-50"}`}>
                      <input type="checkbox" checked={form.requires_image}
                        disabled={!form.supports_image_input}
                        onChange={e => setForm({ ...form, requires_image: e.target.checked })}
                        className="w-4 h-4 rounded accent-[var(--primary)]" />
                      必须上传图片
                    </label>
                  </div>
                  {form.duration_mode === "discrete" && (
                    <div className="mt-4">
                      <label className={labelCls}>可选时长档位（逗号分隔）</label>
                      <input value={form.duration_options_text}
                        onChange={e => setForm({ ...form, duration_options_text: e.target.value })}
                        placeholder="例如：5, 8, 10"
                        className={inputCls} />
                    </div>
                  )}

                  <div className="mt-5 border-t border-[var(--border)] pt-4">
                    <div className="mb-3">
                      <p className="text-sm font-bold text-[var(--foreground)]">分辨率与分档价格</p>
                      <p className="text-xs text-[var(--muted-foreground)] mt-1">勾选两个及以上时，用户端显示分辨率选择；默认档位用于首次进入。</p>
                    </div>
                    <div className="space-y-2">
                      {VIDEO_RESOLUTION_CHOICES.map(resolution => {
                        const enabled = form.resolution_options.includes(resolution);
                        return (
                          <div key={resolution} className={`grid grid-cols-[110px_1fr_1fr_100px] items-center gap-3 rounded-lg border px-3 py-2 ${enabled ? "border-[var(--input)] bg-[var(--background)]" : "border-[var(--border)] bg-[var(--muted)]/10 opacity-70"}`}>
                            <label className="flex items-center gap-2 text-sm font-semibold">
                              <input type="checkbox" checked={enabled} className="accent-[var(--primary)]"
                                onChange={e => {
                                  const options = e.target.checked
                                    ? [...form.resolution_options, resolution]
                                    : form.resolution_options.filter(item => item !== resolution);
                                  const defaultResolution = e.target.checked
                                    ? (form.default_resolution || resolution)
                                    : (form.default_resolution === resolution ? options[0] || "" : form.default_resolution);
                                  setForm({ ...form, resolution_options: options, default_resolution: defaultResolution });
                                }} />
                              {resolution}
                            </label>
                            <label className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                              成本 ¥{videoPriceUnit.includes("输出秒") ? "/秒" : ""}
                              <input type="number" min="0" step="any" disabled={!enabled}
                                value={form.resolution_cost_prices[resolution] ?? ""}
                                onChange={e => setResolutionPrice("resolution_cost_prices", resolution, e.target.value)}
                                className={`${inputCls} py-1.5`} />
                            </label>
                            <label className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                              售价 ¥{videoPriceUnit.includes("输出秒") ? "/秒" : ""}
                              <input type="number" min="0" step="any" disabled={!enabled}
                                value={form.resolution_prices[resolution] ?? ""}
                                onChange={e => setResolutionPrice("resolution_prices", resolution, e.target.value)}
                                className={`${inputCls} py-1.5`} />
                            </label>
                            <label className="flex items-center gap-2 text-xs font-medium">
                              <input type="radio" name="default-video-resolution" disabled={!enabled}
                                checked={form.default_resolution === resolution}
                                onChange={() => setForm({ ...form, default_resolution: resolution })}
                                className="accent-[var(--primary)]" />
                              默认
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </details>
              )}

              {/* 四、管理员备注 */}
              {form.model_type === "drawing" && <details className="rounded-xl border border-[var(--border)] bg-[var(--muted)]/20 p-4">
                <summary className="cursor-pointer text-sm font-semibold">更多接口参数</summary>
                <p className="mt-2 text-xs text-[var(--muted-foreground)]">保留模型所需的额外能力、价格档位和任务参数。填写 JSON 对象；协议、参考图传输和备注使用原有设置。</p>
                <textarea aria-label="图片额外接口参数" aria-invalid={Boolean(imageExtraError)} aria-describedby={imageExtraError ? "image-extra-config-error" : undefined}
                  value={imageExtraRaw} onChange={event => {
                    const raw = event.target.value; setImageExtraRaw(raw);
                    const parsed = parseImageModelExtraConfiguration(raw);
                    if (parsed.ok) { setImageExtraValid(parsed.value); setImageExtraError(""); }
                    else setImageExtraError(parsed.error);
                  }} rows={7} spellCheck={false}
                  className="mt-3 w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-xs text-[var(--foreground)]" />
                {imageExtraError && <p id="image-extra-config-error" role="alert" className="mt-2 text-xs text-red-600">{imageExtraError}</p>}
              </details>}
              <details className={editor.group}>
                <summary>管理员备注</summary>
                <textarea value={form.admin_notes} onChange={e => setForm({ ...form, admin_notes: e.target.value })}
                  placeholder="填写供应商、计费单位、分档成本、并发边界与运维注意事项；不要粘贴明文令牌"
                  rows={isAutoDLH3 ? 9 : 2} className="w-full px-3 py-2.5 rounded-lg border bg-[var(--background)] text-[var(--foreground)] focus:ring-2 focus:ring-[var(--primary)] outline-none text-sm resize-y" />
                <p className="mt-1.5 text-xs text-[var(--muted-foreground)]">该字段仅由管理员接口读取，不进入用户端模型列表或视频工作台。</p>
              </details>

              {/* 绘图模型: 排序 */}
              {form.model_type === "drawing" && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>排序权重</label>
                    <input type="number" min="0" value={form.sort_order}
                      onChange={e => setForm({ ...form, sort_order: parseInt(e.target.value) || 0 })} className={inputCls} />
                  </div>
                  <div className="flex items-end pb-2 text-sm text-[var(--muted-foreground)]">发布后按工作台分配展示</div>
                </div>
              )}
            </>
          )}
        </div>

          <footer className={editor.footer}>
            {saveError && <p role="alert">{saveError}</p>}
            <div>
              <Dialog.Close disabled={saving}>取消</Dialog.Close>
            <button disabled={saving || avatarUploading || saveBlocked || (form.model_type === "drawing" && Boolean(imageExtraError))} onClick={() => {
              if (saving || avatarUploading || saveBlocked) return;
              const parsedImageExtra = form.model_type === "drawing" ? parseImageModelExtraConfiguration(imageExtraRaw) : null;
              if (parsedImageExtra && !parsedImageExtra.ok) { setImageExtraError(parsedImageExtra.error); return; }
              const endpoint = form.model_type === "text" ? (form.proxy_url || form.api_endpoint) : form.api_endpoint;
              const invalid = modelEndpointError(endpoint);
              if (invalid) { alert(invalid); return; }
              if (!form.model_name || (form.model_type !== "text" && !form.name)) {
                alert("请填写模型名称");
                return;
              }
              if (!form.api_key && !reuseSourceId && !(isEdit && apiKeyConfigured)) {
                alert("请填写API密钥");
                return;
              }
              if (form.model_type !== "text" && [form.cost_price, form.cost_per_use].some(value => value === "" || !Number.isFinite(Number(value)) || Number(value) < 0)) {
                alert("请明确填写成本与售价；未知成本不能用0代替，已确认免费时才填写0。");
                return;
              }
              if (form.model_type === "video" && (!form.provider.trim() || !form.protocol_type)) {
                alert("请确认并填写渠道标识，主动选择已核对的接口协议。");
                return;
              }
              if (form.model_type === "text") {
                const prices = [form.input_cost_per_million, form.output_cost_per_million, form.cached_cost_per_million];
                if (prices.some(value => value === "" || !Number.isFinite(Number(value)) || Number(value) < 0)) {
                  alert("请填写输入、输出和缓存命中成本。按供应商合同填写，免费项填 0。");
                  return;
                }
                const margin = Number(form.profit_margin);
                if (form.profit_margin === "" || !Number.isFinite(margin) || margin < 0 || margin >= 100) {
                  alert("请填写有效的非负成本加价率");
                  return;
                }
                if (!Number.isInteger(form.max_context_tokens) || form.max_context_tokens <= 0) {
                  alert("请填写模型实际支持的上下文长度");
                  return;
                }
              }
              if (form.model_type === "text" && (!Number.isInteger(form.max_reply_tokens) || form.max_reply_tokens <= 0 || form.max_reply_tokens > form.max_context_tokens || !Number.isInteger(form.timeout) || form.timeout <= 0)) {
                alert("最大回复 Token 和请求超时必须为正整数，回复 Token 不得超过上下文长度");
                return;
              }
              const modelName = form.model_name || form.name;
              const discreteDurations = form.duration_options_text
                .split(/[,，\s]+/)
                .map(Number)
                .filter(value => Number.isFinite(value) && value > 0);
              const durationOptions = form.duration_mode === "fixed"
                ? [form.duration_seconds]
                : form.duration_mode === "discrete"
                  ? Array.from(new Set(discreteDurations)).sort((a, b) => a - b)
                  : [];
              if (form.model_type === "video" && form.duration_mode === "discrete" && durationOptions.length === 0) {
                alert("请至少填写一个可选时长档位");
                return;
              }
              if (form.model_type === "video" && form.resolution_options.length > 0 && !form.default_resolution) {
                alert("请选择默认分辨率");
                return;
              }
              const resolutionCostPrices = Object.fromEntries(
                form.resolution_options.filter(resolution => Object.hasOwn(form.resolution_cost_prices, resolution)).map(resolution => [resolution, form.resolution_cost_prices[resolution]]),
              );
              const resolutionPrices = Object.fromEntries(
                form.resolution_options.filter(resolution => Object.hasOwn(form.resolution_prices, resolution)).map(resolution => [resolution, form.resolution_prices[resolution]]),
              );
              const baseVideoProtocolConfig = {
                ...form.api_protocol_config,
                supports_duration: form.duration_mode !== "fixed",
                duration_options: durationOptions,
                min_duration: form.duration_mode === "fixed"
                  ? form.duration_seconds
                  : (durationOptions[0] || form.duration_seconds),
                max_duration: form.duration_mode === "fixed"
                  ? form.duration_seconds
                  : (durationOptions.at(-1) || form.max_duration),
                min_submit_duration: form.duration_mode === "fixed"
                  ? form.duration_seconds
                  : (durationOptions[0] || form.duration_seconds),
                resolution_options: form.resolution_options,
                default_resolution: form.default_resolution || undefined,
                resolution: form.default_resolution || undefined,
                resolution_cost_prices: resolutionCostPrices,
                resolution_prices: resolutionPrices,
              };
              const protocolSpecificVideoConfig = form.protocol_type === "secure_skill_video" && modelName === "magi-2" ? {
                  billing_unit: "output_second",
                  exact_duration_only: true,
                  workspace_surfaces: ["ai-video", "storyboard"],
                  persist_result_immediately: true,
                  supports_remote_cancel: false,
                } : form.protocol_type === "autodl_comfyui_workflow" ? {
                  workflow_id: String(form.api_protocol_config.workflow_id || form.model_name),
                  billing_unit: "output_second",
                  persist_result_immediately: true,
                  supports_remote_cancel: false,
                } : form.protocol_type === "autodl_comfyui_h3" ? {
                  workflow_id: "minimax_h3_image_audio_to_video_v2",
                  supports_duration: true,
                  min_duration: 1,
                  max_duration: 10,
                  min_submit_duration: 1,
                  duration_step: 1,
                  billing_unit: "output_second",
                  aspect_ratios: ["16:9", "9:16"],
                  max_reference_images: 9,
                  max_reference_audios: 3,
                  supports_audio_input: true,
                  workspace_surfaces: ["ai-video", "storyboard"],
                  persist_result_immediately: true,
                  supports_remote_cancel: false,
                } : form.protocol_type === "autodl_h3_selfhost" ? {
                  supports_duration: true,
                  duration_options: [5, 10, 15],
                  min_duration: 5,
                  max_duration: 15,
                  min_submit_duration: 5,
                  duration_step: 5,
                  default_duration: 10,
                  exact_duration_only: true,
                  resolution_options: ["480p"],
                  default_resolution: "480p",
                  resolution: "480p",
                  aspect_ratios: ["16:9", "9:16", "1:1"],
                  pixel_size_by_aspect_ratio: { "16:9": "864x480", "9:16": "480x864", "1:1": "768x768" },
                  auto_generate_reference: false,
                  persist_result_immediately: true,
                  supports_remote_cancel: false,
                  billing_unit: "per_use",
                  workspace_surfaces: ["ai-video"],
                } : {};
              const videoProtocolConfig = form.model_type === "video"
                ? Object.assign({}, baseVideoProtocolConfig, protocolSpecificVideoConfig)
                : undefined;
              const defaultResolutionCost = form.default_resolution
                ? resolutionCostPrices[form.default_resolution]
                : undefined;
              const defaultResolutionPrice = form.default_resolution
                ? resolutionPrices[form.default_resolution]
                : undefined;
              const saveData: Record<string, unknown> = {
                ...form,
                name: form.model_type === "text" ? (form.name.trim() || modelName) : form.name,
                model_name: modelName,
                model_type: form.model_type,
                billing_mode: form.model_type === "text" ? "token" : form.billing_mode,
                token_billing_enabled: form.model_type === "text" || form.billing_mode === "token",
                input_cost_per_million: form.input_cost_per_million !== "" && form.input_cost_per_million != null ? parseFloat(String(form.input_cost_per_million)) : null,
                output_cost_per_million: form.output_cost_per_million !== "" && form.output_cost_per_million != null ? parseFloat(String(form.output_cost_per_million)) : null,
                cached_cost_per_million: form.cached_cost_per_million !== "" && form.cached_cost_per_million != null ? parseFloat(String(form.cached_cost_per_million)) : null,
                profit_margin: form.profit_margin !== "" && form.profit_margin != null ? parseFloat(String(form.profit_margin)) : null,
                temperature: form.temperature !== "" && form.temperature != null ? parseFloat(String(form.temperature)) : null,
                response_format: form.response_format || null,
              };
              if (form.model_type === "text") {
                saveData.api_endpoint = endpoint;
                saveData.proxy_url = endpoint;
                saveData.cost_per_use = 0;
                saveData.cost_price = 0;
                saveData.token_rounding_unit = isEdit ? form.token_rounding_unit : 0;
                saveData.enable_web_search = isEdit ? model?.enable_web_search : false;
                // These capabilities may be configured outside the compact text
                // form. Editing a name or price must preserve their saved values.
                saveData.image_parsing = form.image_parsing || "none";
                saveData.file_parsing = form.file_parsing || "none";
                saveData.max_context_rounds = isEdit ? model?.max_context_rounds : 0;
                saveData.api_protocol_config = {
                  ...form.api_protocol_config,
                  provider: getLlmProviderPreset(form.provider)?.provider || form.provider || "custom",
                  protocol: form.protocol_type,
                  auth_scheme: form.api_protocol_config.auth_scheme || "bearer",
                  thinking_strategy: form.api_protocol_config.thinking_strategy || "provider_default",
                  ...(form.protocol_type === "anthropic_messages" ? { protocol_version: form.api_protocol_config.protocol_version || "2023-06-01", output_token_field: "max_tokens" } : {}),
                };
              } else if (form.model_type === "drawing") {
                const imageProtocol = IMAGE_PROTOCOLS.find(item => item.value === form.protocol_type);
                saveData.api_protocol_config = {
                  ...(parsedImageExtra?.ok ? parsedImageExtra.value : imageExtraValid),
                  protocol: form.protocol_type,
                  reference_transport: imageProtocol?.referenceTransport || form.api_protocol_config.reference_transport || "none",
                };
              } else {
                saveData.cost_per_use = defaultResolutionPrice ?? form.cost_per_use;
                saveData.price_per_use = defaultResolutionPrice ?? form.cost_per_use;
                saveData.cost_price = defaultResolutionCost ?? form.cost_price;
                saveData.profit_margin = null;
              }
              if (form.model_type === "video") {
                saveData.duration_seconds = form.duration_seconds;
                saveData.max_duration = form.duration_mode === "fixed"
                  ? form.duration_seconds
                  : (durationOptions.at(-1) || form.max_duration);
                saveData.api_protocol_config = videoProtocolConfig;
              }
              if (!isEdit && reuseSourceId) saveData.credential_source = reuseSourceId;
              if (isEdit && model?.id) saveData.id = model.id;
              if (isEdit && model?.agent_id) saveData.agent_id = model.agent_id;
              const payload = preserveUnchangedVideoEditPayload(model, editBaseline.current, form, saveData);
              onSave(restoring ? { ...payload, restore_model: true, restore_updated_at: model?.updated_at } : payload);
            }}
              className={editor.save}>
              {saving ? "正在建立候选…" : saveBlocked ? "请先核对保存结果" : restoring ? "提交启用" : "保存为候选"}
            </button>
            </div>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
