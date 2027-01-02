import { isPublicHttpsVideoAssetUrl } from "./video-public-url";
import {videoRejectionCategory, videoRefusalEvidence, toApisTerminalFailureCode, type VideoRejection} from './video-submission-diagnostics';
import { gaoruiOmniBody, jimengVideoBody } from "./relay-video-bodies";
import { jimengTier, JIMENG_TASKS, JIMENG_MIN_SECONDS } from "./suanlicheng-jimeng";
import { createHash } from "node:crypto";
import { seedanceRelayBody } from "./video-seedance-relay";
import { gaoruiSeedanceNativeParameters, gaoruiSeedanceNativeBody, isGaoruiSeedanceNativeModel, isGaoruiSeedanceNativePollModel } from "./gaorui-seedance-native-contract";
import { gaoruiVideoCreateContractAdmission } from "./gaorui-video-contract-admission";
import { gaoruiH3NativeBody, isGaoruiH3NativeModel } from "./gaorui-h3-native-contract";
import { gaoruiGrokNativeBody, isGaoruiGrokNativeModel } from "./gaorui-grok-native-contract";
import type { GaoruiTrustedPersonAsset } from "./gaorui-provider-asset-contract";
import { secureSkillKlingBody } from "./video-secure-skill-kling";
import {
  isSecureSkillH3Reference, secureSkillH3ReferenceBody,
  SECURE_SKILL_H3_REFERENCE_CONTRACT, SECURE_SKILL_H3_REFERENCE_SUBMIT,
} from "./video-secure-skill-h3-reference";
import { isSecureSkillNativeVideoModel, secureSkillNativeVideoBody, secureSkillWan3Media } from "./video-secure-skill-native";
import {
  SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT, WAN3_DASHSCOPE_ORIGIN, WAN3_DASHSCOPE_SUBMIT,
  isSecureSkillWan3Dashscope, secureSkillWan3DashscopeBody,
} from "./video-secure-skill-wan3-dashscope";
import { detectDoubaoSeedanceEndpoint, doubaoSeedanceTaskBody, isDirectArkSeedance, validateDoubaoSeedanceParameters } from "./video-doubao-seedance-relay";
import { parseVideoTokenUsage, type VideoTokenUsage } from "./video-token-billing";
import { toApisVideoBody, isToApisVideoEndpoint } from "./toapis-video-contract";
import { submitVolcDigitalHuman, pollVolcDigitalHuman } from './volcengine-digital-human';
import { submitVideoRetalk } from './digital-human-provider';
import { videoProviderFetch as fetch, withVideoProviderRequestAudit, type VideoProviderRequestReceipt } from "./video-provider-request-audit";
import { isProviderCancellationStatus } from "./video-cancellation";
import { sanitizeVideoProviderDiagnostic } from "./video-error-policy";
/**
 * 多协议视频API适配器
 * 支持13+种视频生成协议，统一接口调用
 *
 * 【蓝猫通道隔离说明】
 * lanmao_video 协议委托给 video-lanmao-proxy.ts 独立模块处理：
 * - 提交：generateLanmaoVideo()
 * - 轮询：pollLanmaoVideo()
 * 隔离保证：蓝猫专属代码在独立文件中，不影响其他协议
 *
 * 协议列表：
 * 1. siliconflow_kling - 硅基流动·可灵
 * 2. siliconflow_vidu  - 硅基流动·Vidu
 * 3. openai_compatible - OpenAI兼容格式（标准 /v1/video/generations）
 * 4. unified_video     - 视频统一格式（通过 /v1/chat/completions 代理，异步返回task_id）
 * 5. grok_video        - Grok视频格式（通过 /v1/chat/completions 代理，同步返回视频URL）
 * 6. runway            - Runway Gen-3/4
 * 7. replicate         - Replicate平台
 * 8. kling             - 可灵原生协议（兼容旧数据）
 * 9. kling_official    - 可灵官方API协议（云雾AI中转 /kling/v1/videos/text2video）
 * 10. veo_newapi       - Veo NewAPI协议（OpenClaw等中转 POST /v1/videos 提交，GET /v1/videos/{id} 轮询）
 * 11. gaorui_video      - 高瑞视频协议（gaorui.cc 专用，POST /v1/videos 提交，GET /v1/videos/{id} 轮询）
 * 12. openapi_video     - 通用OpenAPI视频协议（数据驱动，配置即生效，无需改代码）
 * 13. lanmao_video      - 蓝猫视频专属通道（POST /v1/videos 异步提交，GET /v1/videos/{id} 轮询）
 * 14. secure_skill_video - 渠道A通用视频协议（OpenAI-style 异步视频接口）
 * 15. secure_skill_enterprise_video - Secure Skill 企业视频（POST /v1/videos，GET /v1/videos/{id}）
 * 15. secure_skill_flow_jobs - 渠道A Flow Jobs 协议（VEO / Omni，POST /v1/jobs，GET /v1/jobs/{id}）
 * 16. secure_skill_wan3_video - 渠道A Wan3 标准协议（POST /v1/videos/generations，GET /v1/videos/tasks/{id}）
 * 17. secure_skill_doubao_seedance - 渠道A Seedance 任务中转协议（POST/GET /api/v3/contents/generations/tasks）
 * 16. autodl_comfyui_h3 - AutoDL 托管 MiniMax H3（原样 Token、异步 task_id、多图/多音频）
 * 17. autodl_h3_selfhost - AutoDL 自租 GPU 实例 MiniMax H3（独立 Bearer 网关）
 *
 * 【openapi_video 协议说明】
 * 适用于所有遵循 POST提交+GET轮询 模式的视频API，通过 api_protocol_config JSONB 字段驱动差异：
 * - submit_path: 提交路径（如 /v1/videos）
 * - poll_path: 轮询路径（如 /v1/videos/{id}）
 * - duration_field: 时长字段名（如 seconds 或 duration）
 * - image_field: 参考图字段名（如 image_url 或 image）
 * - size_field: 分辨率字段名（如 size）
 * - video_url_path: 视频URL提取路径（如 metadata.video_url）
 * - task_id_path: 任务ID提取路径（如 id）
 * - status_path: 状态字段路径（如 status）
 * - status_mapping: 状态值映射（如 {"completed":"success","failed":"failed"}）
 * 管理员在后台填写API地址+密钥+模型名+协议配置 → 保存即生效，零代码。
 *
 * 实测结论（2026-05）：
 * - 云雾AI支持可灵官方API格式：POST /kling/v1/videos/text2video 提交，GET 同路径+task_id 轮询
 * - 可灵参数：{prompt, cfg_scale, mode:"std"|"pro", duration:"5"|"10", aspect_ratio}
 * - 可灵返回：{data: {task_id, task_status:"submitted"|"processing"|"succeed"|"failed"}}
 * - grok-video-3：同步模式，请求等待1-3分钟后返回视频URL（在content的Markdown中）
 * - veo系列：异步模式，立即返回task_id + content_url，需轮询（但部分平台轮询不通）
 * - Veo NewAPI协议：POST /v1/videos 提交返回{id/task_id, status:"in_progress"}，GET /v1/videos/{id} 轮询
 *   返回{status:"in_progress"|"completed"|"failed", progress:0-100, video_url}
 *   支持模型：veo_3_1, veo_3_1-4K, veo_3_1-fast, veo_3_1-fast-4K, veo_3_1-lite, veo_3_1-lite-4K
 * 11. yunwu_video       - 云雾视频专属通道（连接预检+双格式兼容+隔离保障，POST /v1/video/create 提交，GET /v1/video/query 轮询）
 *
 * 云雾视频专属通道（2026-06 独立隔离）：
 * - 提交：POST {base}/v1/video/create  {model, prompt, aspect_ratio, size, duration, images}
 * - 响应格式A（嵌套）：{data: {task_id: "task_xxx", status: "processing"}, code: 200}
 * - 响应格式B（根级）：{id: "grok:xxx", status: "processing", status_update_time}
 * - 轮询：GET {base}/v1/video/query?id={task_id}
 * - 轮询返回：{data: {status, video_url, progress}} 或 {status, video_url, progress}
 * - 状态流转：pending → image_downloading → video_generating → video_generation_completed →
 *   video_upsampling → video_upsampling_completed → completed
 * - 失败态：video_generation_failed, video_upsampling_failed, failed, error, terminated, cancelled
 * - 连接预检：5秒快速检测上游可达性，不可达立即反馈
 * - 隔离性：云雾专属代码路径，不影响其他平台
 *
 * 支持模型：grok-video-3, grok-video-3-10s, veo3.1-fast 等
 * 支持比例：16:9, 9:16, 1:1, 3:2, 2:3（2026-06-10 实测验证，直接透传用户选择即可）
 */

import { buildApiRootEndpoint, buildOpenAIEndpoint } from "./api-endpoints";
import { generateLanmaoVideo, pollLanmaoVideo } from "./video-lanmao-proxy";
import { generateSuanlichengVideo, pollSuanlichengVideo } from "./video-suanlicheng";
import { readSuanlichengMaterial } from "./video-suanlicheng-material";
import { extractPromptDurationSeconds } from "./video-prompt-timing";
import { getGaoruiVeoComponentsReferenceLimit } from "./video-input-contract";
import { generateAutodlH3SelfhostVideo, pollAutodlH3SelfhostVideo } from "./video-autodl-h3-selfhost";
import {
  AUTODL_COMFYUI_WORKFLOW_PROTOCOL,
  generateAutodlComfyuiWorkflow,
  pollAutodlComfyuiWorkflow,
} from "./video-autodl-comfyui-workflow";

export interface VideoGenerateParams {
  /** Only set on the server for storyboard orders, never a client routing override. */
  storyboardBoardReference?: boolean;
  /** Server-side resolver for the already owned original. Never taken from JSON. */
  prepareStoryboardPanels?: (firstOnly?: boolean, panelCount?: 4 | 5) => Promise<string[] | null>;
  /** Authenticated server-side owner; never read this value from the request body. */
  inputOwnerId?: string;
  /** Server-only certificates produced by owned Gaorui person-asset preparation. */
  gaoruiTrustedPersonAssets?: GaoruiTrustedPersonAsset[];
  /** Server-only current owned person identity; never copy from an arbitrary body field. */
  gaoruiOwnedPersonAssetId?: string;
  onProviderRequest?: (receipt: VideoProviderRequestReceipt) => Promise<void>;
  prompt: string;
  /** 首帧图/参考图URL（最通用的图生视频入口） */
  imageUrl?: string;
  /** 尾帧图URL（部分模型支持首尾帧控制，如可灵） */
  lastFrameUrl?: string;
  /** 参考图URL（风格参考，优先级低于首帧图） */
  referenceImageUrl?: string;
  /** Internal acknowledgement window for Commerce native multimodal submissions. */
  commerceReferenceSubmission?: boolean;
  /** 源视频URL（视频编辑模型如omni_flash_abra_edit需要） */
  sourceVideoUrl?: string;
  /** Verified by the commerce server. Never accept raw seconds from the browser or send them to the provider. */
  sourceBillingSeconds?: number;
  /** Explicit Ark video task intent. A source clip alone does not imply permission to edit its duration. */
  seedanceVideoMode?: "reference" | "edit" | "extend";
  /** Explicitly preserve the full audio by extending VideoRetalk source frames. */
  videoExtension?: boolean;
  /** 参考音频URL（数字人口播、口型同步与多模态视频生成） */
  audioUrl?: string;
  /** 多参考图URL；支持多图工作流时按顺序映射到 ref_image_0..N */
  imageUrls?: string[];
  /** 多参考音频URL；支持多音频工作流时按顺序映射到 ref_audio_0..N */
  audioUrls?: string[];
  /** Whether the provider should keep or synthesize an output audio track. Reference audio remains an independent input. */
  generateAudio?: boolean;
  negativePrompt?: string;
  duration?: number;
  /** Reserved until an adapter explicitly maps the value to its provider payload. */
  fps?: string | number | null;
  /** Reserved until an adapter explicitly maps the value to its provider payload. */
  seed?: string | number | null;
  aspectRatio?: string;
  /** 像素分辨率，如 "1280x720"，部分协议需要像素尺寸而非比例 */
  resolution?: string;
  /** 分辨率等级，如 "720p"/"1080p"/"4k"，omni系列模型使用此参数 */
  resolutionTier?: string;
  /** API 路由可传入用户是否显式选择了参数；直接调用时有值即视为显式选择。 */
  userProvidedOptions?: {
    resolution?: boolean;
  };
  /** 供应商提交幂等键；只由明确支持的协议使用。 */
  idempotencyKey?: string;
}

export interface VideoTaskResult {
  taskId: string;
  /** Status transport failed. A zero value denotes an unreadable reply or local transport failure. */
  queryHttpStatus?: number;
  /** Validated supplier token counters; absent usage must remain pending billing. */
  usage?: VideoTokenUsage;
  status: "processing" | "queued" | "success" | "failed";
  videoUrl?: string;
  /** 异步任务的content_url，用于后续轮询 */
  contentUrl?: string;
  /** 上游生成进度；兼容 0-1 与 0-100，输出层统一换算为百分比 */
  progress?: number | null;
  error?: string;
  /** Provider explicitly reported a terminal cancellation, not a generic failure. */
  terminalState?: "cancelled";
  /** 视频URL需要服务端代理才能播放（如 /content 需认证的URL） */
  needsProxy?: boolean;
  /** A dispatched request without a reliable acknowledgement must not be resubmitted. */
  submissionOutcome?: "unknown";
  submissionRejection?: VideoRejection;
  refusalEvidence?: ReturnType<typeof videoRefusalEvidence>;
  /** Redacted receipt facts for reconciling an unknown upstream submission. */
  submissionReceipt?: VideoSubmissionReceiptEvidence;
}

export interface VideoSubmissionReceiptEvidence {
  schemaVersion: 1;
  receiptState: "response_received" | "response_body_unreadable" | "transport_unavailable";
  endpointHost: string;
  providerRequestKeySha256: string;
  httpStatus?: number;
  contentType?: string;
  responseBodyBytes?: number;
  responseBodySha256?: string;
  responseParseState?: "json_object" | "json_non_object" | "empty" | "malformed" | "unreadable";
  /** Internal response clue only; never establishes task acceptance or a terminal outcome. */
  diagnosticCategory?: "provider_busy" | "credential_rejected" | "parameter_rejected" | "provider_error" | "unclassified";
  locationPresent?: boolean;
  locationSha256?: string;
  candidateFieldPaths?: string[];
}

export interface VideoModelConfig {
  id: string;
  name: string;
  provider: string;
  api_endpoint: string;
  api_key: string;
  protocol_type: string;
  price_per_use: number;
  duration_seconds: number;
  supports_image_input: boolean;
  /** 代理平台的实际模型名（如 grok-video-3），与数据库id不同 */
  model_name?: string;
  /** 通用协议配置（数据驱动，仅 openapi_video 协议使用） */
  api_protocol_config?: ApiProtocolConfig;
}

/** 通用OpenAPI视频协议配置 — 数据驱动，配置即生效 */
export interface ApiProtocolConfig {
  adapter_contract?: string;
  price_cny_per_usd?: number;
  bills_input_video_seconds?: boolean;
  max_reference_files?: number;
  provider_group_id?: number | string;
  max_reference_videos?: number;
  provider_channel?: string;
  /** Explicit provider wire family; distinct from acceptance/canary diagnostics. */
  protocol_family?: "seedance_native_content";
  /** Whether this provider group accepts an optional reference video. */
  supports_source_video?: boolean;
  token_sale_prices_per_million?: Record<string, number>;
  token_cost_prices_per_million?: Record<string, number>;
  /** 提交路径，如 /v1/videos（默认从 api_endpoint 推导） */
  submit_path?: string;
  /** 轮询路径，如 /v1/videos/{id}（{id}会被替换为任务ID） */
  poll_path?: string;
  /** 时长字段名，如 seconds 或 duration（默认 duration） */
  duration_field?: string;
  /** 用户目标时长选项；允许与供应商最小提交时长不同，成功后由本地裁切。 */
  duration_options?: number[];
  /** 供应商实时契约的最小提交时长。 */
  min_submit_duration?: number;
  /** 供应商工作流公开元数据中的最小时长。 */
  min_duration?: number;
  /** 供应商工作流公开元数据中的最大时长。 */
  max_duration?: number;
  /** 可选时长步长；1 表示只允许整数秒。 */
  duration_step?: number;
  /** 参考图字段名，如 image_url 或 image（默认 image） */
  image_field?: string;
  /** 参考图字段类型：single=单值（如 "url"），array=数组（如 ["url"]）（默认 single） */
  image_field_type?: "single" | "array";
  /** 分辨率字段名，如 size 或 resolution（默认 size） */
  size_field?: string;
  /** NewAPI 提交编码；未配置时保持历史 JSON 行为。 */
  request_format?: "json" | "multipart";
  /** multipart 的 size 值来源；Grok 使用画幅，Veo/Omni 通常使用像素尺寸。 */
  size_value_source?: "aspect_ratio" | "pixel_size" | "resolution";
  /** JSON 模式显式发送分辨率时的字段名。 */
  resolution_field?: string;
  /** 对用户启用的分辨率档；H3 增强档只有真实验收后才可进入该数组。 */
  resolution_options?: string[];
  default_resolution?: string;
  resolution?: string;
  /** 工作流公开支持的画幅。 */
  aspect_ratios?: string[];
  /** H3 用户展示标签，严格区分原生与后处理增强。 */
  resolution_labels?: Record<string, string>;
  /** Explicit Muse catalog alias: displayed as model-default quality, no pixel promise. */
  native_resolution?: string;
  provider_resolution_policy?: "omit-model-default";
  public_default_resolution_alias?: "720p";
  /** H3 每档实际提交给基础工作流的像素尺寸。 */
  input_pixel_size_by_resolution?: Record<string, Record<string, string>>;
  /** H3 每档最终验收输出像素尺寸。 */
  output_pixel_size_by_resolution?: Record<string, Record<string, string>>;
  /** H3 网关 output_tier 映射；依次为 base / 1080p / 2K。 */
  gateway_output_tier_by_resolution?: Record<string, string>;
  /** 已公开的 resolution|duration|aspectRatio 组合。 */
  supported_combinations?: string[];
  /** 真实生成成功的组合，仅用于证据披露，不作公开白名单。 */
  direct_verified_combinations?: string[];
  combination_verification_mode?: Record<string, string>;
  verification_notice?: string;
  /** 视频URL提取路径（点分隔），如 metadata.video_url 或 video_url（默认 video_url） */
  video_url_path?: string;
  /** 任务ID提取路径（点分隔），如 id 或 data.task_id（默认 id） */
  task_id_path?: string;
  /** 状态字段提取路径（点分隔），如 status 或 data.status（默认 status） */
  status_path?: string;
  /** 状态值映射：平台原始值 → 系统标准值（success/failed/processing/queued） */
  status_mapping?: Record<string, string>;
  /** 进度字段提取路径（点分隔），如 progress（可选） */
  progress_path?: string;
  /** 轮询风格：path=路径参数 /v1/videos/{id}，query=查询参数 /v1/video/query?id=xxx（默认 path） */
  poll_style?: "path" | "query";
  /** 查询参数风格时的参数名（默认 id） */
  poll_param_name?: string;
  /** 宽高比字段名，如 aspect_ratio（可选，不设置则不发送该字段） */
  aspect_ratio_field?: string;
  /** NewAPI 特定模型不接受任何宽高比字段时显式省略；默认仍发送 ratio 以兼容既有模型。 */
  omit_aspect_ratio?: boolean;
  /** 数字人/视频编辑通道是否必须提供源视频。 */
  requires_source_video?: boolean;
  /** 数字人口播与口型同步使用的音频字段。 */
  audio_field?: string;
  /** 视频编辑通道使用的源视频字段。 */
  source_video_field?: string;
  /** 是否要求上游同时生成/保留音轨。 */
  generate_audio?: boolean;
  /** 协议明确接受用户音轨开关；未开启时禁止透传。 */
  supports_generate_audio_toggle?: boolean;
  /** 协议音轨开关字段名，默认 generate_audio。 */
  generate_audio_field?: string;
  /** 协议反向提示词字段名；未配置时不得猜测上游 schema。 */
  negative_prompt_field?: string;
  /** 托管工作流 ID（例如 minimax_h3_image_audio_to_video_v2）。 */
  workflow_id?: string;
  /** AutoDL ComfyUI 工作流的精确输入形态。 */
  workflow_input_mode?: "text" | "flexible_image" | "multi_image" | "first_last_frame" | "image_audio_lipsync" | "multi_image_audio";
  /** 工作流是否接收 prompt；对口型工作流为 false。 */
  supports_prompt?: boolean;
  /** 供应商明确支持时才发送 prompt_optimize；默认省略以兼容严格协议。 */
  prompt_optimize?: boolean;
  /** 提交前要求的最少参考图数量。 */
  required_reference_images?: number;
  /** 提交前要求的最少参考音频数量。 */
  required_reference_audios?: number;
  /** 是否必须同时提供首帧和尾帧。 */
  requires_first_frame?: boolean;
  requires_last_frame?: boolean;
  /** 最大参考图数量。 */
  max_reference_images?: number;
  /** 最大参考音频数量。 */
  max_reference_audios?: number;
  /** 是否支持参考音频。 */
  supports_audio_input?: boolean;
  supports_source_video_input?: boolean;
  /** false 时禁止系统在用户未上传图片时偷偷生成参考图。 */
  auto_generate_reference?: boolean;
  /** true 时仅接受 duration_options 中的原生时长，不做向上取整后裁切。 */
  exact_duration_only?: boolean;
  /** 画幅到供应商像素尺寸的审计配置。 */
  pixel_size_by_aspect_ratio?: Record<string, string>;
  /** 计费单位；output_second 表示按输出视频秒数计费。 */
  billing_unit?: "per_use" | "output_second";
  /** 允许模型出现的工作台。 */
  workspace_surfaces?: string[];
  /** 上游结果 URL 短效时，成功后立即转存到对象存储。 */
  persist_result_immediately?: boolean;
  /** 上游是否提供真实远程取消。 */
  supports_remote_cancel?: boolean;
  /** 远程取消使用的 HTTP 方法；仅在 supports_remote_cancel=true 时生效。 */
  cancel_method?: "POST" | "DELETE";
  /** 同源取消路径，可用 {id} 或 {task_id} 绑定上游任务编号。 */
  cancel_path?: string;
  /** 上游任务编号放入路径、查询参数或 JSON 请求体。 */
  cancel_task_id_placement?: "path" | "query" | "json";
  /** 查询参数或 JSON 字段名，默认 id。 */
  cancel_task_id_field?: string;
  /** 可选的同源状态确认路径；取消响应不是终态时读取该路径。 */
  cancel_confirm_path?: string;
}

const PRICED_PARAMETER_GUARDED_PROTOCOLS = new Set([
  "siliconflow_kling",
  "kling_official",
  "replicate",
  "autodl_comfyui_workflow",
  "autodl_comfyui_h3",
  "autodl_h3_selfhost",
]);

const BUILTIN_RESOLUTION_FIELD_PROTOCOLS = new Set([
  "autodl_comfyui_workflow",
  "autodl_comfyui_h3",
  "autodl_h3_selfhost",
]);

export type VideoParameterContractIssue = {
  status: 422;
  code: "VIDEO_PARAMETER_INVALID" | "VIDEO_PARAMETER_CONFLICT" | "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL";
  parameter: "duration" | "resolution" | "negativePrompt" | "generateAudio" | "fps" | "seed" | "aspectRatio" | "mediaInputs";
  message: string;
  acceptedValues?: Array<string | number>;
};

export class VideoParameterContractError extends Error {
  readonly status = 422 as const;
  readonly code: VideoParameterContractIssue["code"];
  readonly parameter: VideoParameterContractIssue["parameter"];
  readonly acceptedValues?: Array<string | number>;

  constructor(issue: VideoParameterContractIssue) {
    super(issue.message);
    this.name = "VideoParameterContractError";
    this.code = issue.code;
    this.parameter = issue.parameter;
    this.acceptedValues = issue.acceptedValues;
  }
}

function configuredPositiveDurations(config: VideoModelConfig): number[] {
  const configured = config.api_protocol_config?.duration_options;
  if (!Array.isArray(configured)) return [];
  return [...new Set(configured.map(Number).filter((value) => Number.isFinite(value) && value > 0))];
}

const NATIVE_INTEGER_DURATION_PROTOCOLS = new Set([
  "secure_skill_kling_video",
  "secure_skill_grok_video", "secure_skill_video", "secure_skill_enterprise_video",
  "secure_skill_wan3_video", "autodl_comfyui_h3",
]);

function nativeIntegerDurationIssue(config: VideoModelConfig, params: VideoGenerateParams): VideoParameterContractIssue | null {
  if (!NATIVE_INTEGER_DURATION_PROTOCOLS.has(config.protocol_type)) return null;
  const protocol = config.api_protocol_config || {};
  const duration = Number(params.duration ?? config.duration_seconds ?? 5);
  const fail = (message: string): VideoParameterContractIssue => ({
    status: 422, code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL", parameter: "duration", message,
  });
  if (!Number.isInteger(duration) || duration <= 0) {
    return fail("当前协议仅支持正整数原生秒数，不能取整后提交，本次未提交上游");
  }
  const options = configuredPositiveDurations(config);
  const defaultMinimum = config.protocol_type === "secure_skill_kling_video" ? 3 : config.protocol_type === "secure_skill_enterprise_video" ? 5
    : config.protocol_type === "secure_skill_wan3_video" ? 2 : 1;
  const defaultMaximum = config.protocol_type === "secure_skill_kling_video" ? 30 : config.protocol_type === "autodl_comfyui_h3" ? 10
    : config.protocol_type === "secure_skill_wan3_video" ? 30 : options.length ? Math.max(...options) : 15;
  const minimum = Number(protocol.min_duration ?? defaultMinimum);
  const minimumSubmit = Number(protocol.min_submit_duration ?? minimum);
  const maximum = Number(protocol.max_duration ?? defaultMaximum);
  if (![minimum, minimumSubmit, maximum].every(value => Number.isFinite(value) && value > 0)
    || maximum < Math.max(minimum, minimumSubmit)) {
    return fail("协议时长边界配置无效，本次未提交上游");
  }
  const protocolMaximum = config.protocol_type === "secure_skill_kling_video" ? 30 : config.protocol_type === "autodl_comfyui_h3" ? 10
    : config.protocol_type === "secure_skill_wan3_video" ? 30 : Number.POSITIVE_INFINITY;
  if (duration < Math.max(minimum, minimumSubmit) || duration > maximum || duration > protocolMaximum) {
    return fail('当前协议原生时长须在 ' + Math.max(minimum, minimumSubmit) + '–' + maximum + ' 秒之间，本次未提交上游');
  }
  if (options.length && !options.includes(duration)) {
    return { ...fail('当前协议只支持原生时长：' + options.join('/') + ' 秒'), acceptedValues: options };
  }
  return null;
}

function exactNativeIntegerDuration(config: VideoModelConfig, params: VideoGenerateParams): number {
  const issue = nativeIntegerDurationIssue(config, params);
  if (issue) throw new VideoParameterContractError(issue);
  return Number(params.duration ?? config.duration_seconds ?? 5);
}

function requestedResolution(params: VideoGenerateParams): { value: string; explicit: boolean; conflict: boolean } {
  const pixel = typeof params.resolution === "string" ? params.resolution.trim() : "";
  const tier = typeof params.resolutionTier === "string" ? params.resolutionTier.trim() : "";
  const conflict = Boolean(pixel && tier && pixel.toLowerCase() !== tier.toLowerCase());
  return {
    value: tier || pixel,
    explicit: params.userProvidedOptions?.resolution ?? Boolean(pixel || tier),
    conflict,
  };
}

// Muse uses distinct frame and reference slots. This branch never falls back
// to the legacy size/quality/image_urls schema or to another relay's Muse.
function isGaoruiMuse(config: VideoModelConfig) {
  return config.protocol_type === "gaorui_video" && config.model_name === "muse-video-2.0";
}

function gaoruiMuseBody(config: VideoModelConfig, params: VideoGenerateParams, dispatch: boolean) {
  const fail = (parameter: VideoParameterContractIssue["parameter"], message: string): never => {
    throw new VideoParameterContractError({ status: 422, code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL",
      parameter, message: "Meta Muse 2.0 " + message + "，本次未提交" });
  };
  if (!/^https:\/\/gaorui\.cc(?:\/v1)?\/?$/u.test(config.api_endpoint)
    || config.api_protocol_config?.adapter_contract !== "gaorui_muse_video_2.v1") {
    fail("mediaInputs", "需要绑定高瑞原生接口");
  }
  const seconds = params.duration ?? config.duration_seconds;
  if (!Number.isInteger(seconds) || seconds < 4 || seconds > 30) fail("duration", "仅支持 4 至 30 整数秒");
  const ratio = params.aspectRatio || "16:9";
  if (!["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"].includes(ratio)) fail("aspectRatio", "画幅不支持");
  if (params.resolutionTier && params.resolutionTier !== "720p"
    || params.resolution && !["720p", "1280x720", "720x1280"].includes(params.resolution)
    || params.resolution === "1280x720" && ratio !== "16:9" || params.resolution === "720x1280" && ratio !== "9:16") {
    fail("resolution", "仅支持 720p 和匹配的画幅");
  }
  if (params.generateAudio !== undefined && params.generateAudio !== true) fail("generateAudio", "不支持关闭全部声音");
  if (typeof params.prompt !== "string" || !params.prompt.trim()) fail("mediaInputs", "需要提示词");
  if (params.negativePrompt !== undefined && (typeof params.negativePrompt !== "string" || params.negativePrompt.length > 1000)) {
    fail("negativePrompt", "负向提示词最多 1000 字");
  }
  const slot = (value?: string) => value === undefined || typeof value === "string" && !value.trim() ? [] : [value];
  if (params.imageUrls !== undefined && !Array.isArray(params.imageUrls)
    || params.audioUrls !== undefined && !Array.isArray(params.audioUrls)) fail("mediaInputs", "参考素材格式不正确");
  const first = slot(params.imageUrl)[0], last = slot(params.lastFrameUrl)[0];
  const images = [...slot(params.referenceImageUrl), ...(params.imageUrls ?? [])];
  const audios = [...slot(params.audioUrl), ...(params.audioUrls ?? [])];
  const video = slot(params.sourceVideoUrl)[0];
  const all = [...slot(params.imageUrl), ...slot(params.lastFrameUrl), ...slot(params.sourceVideoUrl), ...images, ...audios];
  if (all.some(value => typeof value !== "string" || !value.trim() || (dispatch && !isPublicHttpsVideoAssetUrl(value)))) {
    fail("mediaInputs", "素材地址无效，需要可访问的 HTTPS 地址");
  }
  if (images.length > 20 || audios.length > 5) fail("mediaInputs", "参考图最多 20 张、参考音频最多 5 段");
  if (last && !first) fail("mediaInputs", "尾帧需要同时提供首帧");
  const extend = params.seedanceVideoMode === "extend";
  if (params.seedanceVideoMode === "edit" || extend && !video) fail("mediaInputs", "视频模式不匹配");
  if (first && (images.length || audios.length || video) || extend && (images.length || audios.length)) {
    fail("mediaInputs", "首尾帧、续写和多素材参考需分开使用");
  }
  return { model: config.model_name, prompt: params.prompt, seconds: String(seconds), resolution: "720p",
    aspect_ratio: ratio, mute_voice: false, ...(params.negativePrompt ? {negative_prompt: params.negativePrompt} : {}),
    ...(first ? {first_frame: first} : {}), ...(last ? {last_frame: last} : {}),
    ...(images.length ? {reference_images: images} : {}), ...(audios.length ? {reference_audios: audios} : {}),
    ...(video ? extend ? {previous_video: video} : {reference_videos: [video]} : {}) };
}

/**
 * Guard the priced parameters whose legacy adapters previously omitted or
 * altered values. A configured field is the explicit protocol declaration;
 * absent declarations fail closed instead of guessing an upstream schema.
 */
export function validateVideoParameterContract(
  config: VideoModelConfig,
  params: VideoGenerateParams,
): VideoParameterContractIssue | null {
  const jimeng = config.protocol_type === "newapi_video" && jimengTier(config.api_endpoint, config.model_name);
  if (jimeng) {
    const seconds = params.duration ?? config.duration_seconds;
    if (!Number.isInteger(seconds) || seconds < JIMENG_MIN_SECONDS || seconds > jimeng.max) {
      return { status: 422, code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL", parameter: "duration",
        message: `该规格仅支持 ${JIMENG_MIN_SECONDS}–${jimeng.max} 整数秒，本次未提交。` };
    }
  }
  const plainSeedance = config.protocol_type === "gaorui_video" && ["seedance-2.0", "seedance-2.5"].includes(String(config.model_name));
  const firstFrame = typeof params.imageUrl === "string" && Boolean(params.imageUrl.trim());
  const adaptiveFirstFrame = plainSeedance && config.model_name === "seedance-2.5" && firstFrame && gaoruiVideoCreateContractAdmission(config).ready;
  const doubao = config.protocol_type === "secure_skill_doubao_seedance";
  let ark = false;
  if (doubao) {
    try {
      ark = isDirectArkSeedance(config);
      if (ark) validateDoubaoSeedanceParameters(config, params);
    } catch (error) {
      const message = error instanceof Error ? error.message : "方舟视频参数无效";
      const parameter = /时长/u.test(message) ? "duration" : /画幅/u.test(message) ? "aspectRatio"
        : /计费档/u.test(message) ? "resolution" : /声音开关/u.test(message) ? "generateAudio"
        : /负面提示词/u.test(message) ? "negativePrompt" : "mediaInputs";
      return { status: 422, code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL", parameter, message };
    }
  }
  if (config.api_protocol_config?.adapter_contract === SECURE_SKILL_H3_REFERENCE_CONTRACT) {
    try { secureSkillH3ReferenceBody(config, params); } catch (error) {
      const message = error instanceof Error ? error.message : "H3 视频参数无效";
      const parameter = /时长/u.test(message) ? "duration" : /画幅/u.test(message) ? "aspectRatio"
        : /分辨率/u.test(message) ? "resolution" : /有声/u.test(message) ? "generateAudio"
        : /反向提示词/u.test(message) ? "negativePrompt" : "mediaInputs";
      return { status: 422, code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL", parameter, message };
    }
  }
  const wanDashscope = isSecureSkillWan3Dashscope(config);
  if (config.api_protocol_config?.adapter_contract === SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT && !wanDashscope)
    return { status: 422, code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL", parameter: "mediaInputs",
      message: "万相视频模型与渠道协议不匹配，本次未提交上游" };
  const acceptsAdaptive = wanDashscope || ark || (doubao && config.model_name === "doubao-seedance-2-5-flash-261115")
    || (config.protocol_type === "gaorui_video" && isGaoruiSeedanceNativeModel(config.model_name)
      && (!plainSeedance || (firstFrame && gaoruiVideoCreateContractAdmission(config).ready)));
  if ((adaptiveFirstFrame && params.aspectRatio !== "adaptive") || (params.aspectRatio === "adaptive" && !acceptsAdaptive)) {
    return { status: 422, code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL", parameter: "aspectRatio",
      message: adaptiveFirstFrame ? "当前型号带首帧时须选择跟随首帧比例 adaptive，本次未计费、未提交上游" : "当前输入须选择固定合法画幅，本次未计费、未提交上游",
      acceptedValues: adaptiveFirstFrame ? ["adaptive"] : ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] };
  }
  const fpsProvided = params.fps !== undefined
    && params.fps !== null
    && String(params.fps).trim() !== "";
  if (fpsProvided) {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL",
      parameter: "fps",
      message: "当前视频适配器尚未承诺帧率参数会原样提交，本次未计费、未提交上游",
    };
  }

  const seedProvided = params.seed !== undefined
    && params.seed !== null
    && String(params.seed).trim() !== "";
  if (seedProvided) {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL",
      parameter: "seed",
      message: "当前视频适配器尚未承诺随机种子会原样提交，本次未计费、未提交上游",
    };
  }

  if (config.protocol_type === "gaorui_video" && isGaoruiSeedanceNativeModel(config.model_name)) {
    try { gaoruiSeedanceNativeParameters(config, params); } catch (error) {
      const message = error instanceof Error ? error.message : "Seedance 参数合同无效";
      const parameter = /INPUT_UNSUPPORTED/u.test(message) ? "mediaInputs" : /RESOLUTION/u.test(message) ? "resolution" : /DURATION/u.test(message) ? "duration" : /RATIO/u.test(message) ? "aspectRatio" : /NEGATIVE/u.test(message) ? "negativePrompt" : /AUDIO/u.test(message) ? "generateAudio" : "resolution";
      return { status: 422, code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL", parameter, message };
    }
  }
  if (isGaoruiMuse(config)) {
    try { gaoruiMuseBody(config, params, false); } catch (error) {
      if (error instanceof VideoParameterContractError) return { status: 422, code: error.code, parameter: error.parameter, message: error.message };
      throw error;
    }
    return null;
  }
  const nativeDurationIssue = nativeIntegerDurationIssue(config, params);
  if (nativeDurationIssue) return nativeDurationIssue;

  if (!PRICED_PARAMETER_GUARDED_PROTOCOLS.has(config.protocol_type)) return null;

  const parsedDuration = Number(params.duration ?? config.duration_seconds);
  if (!Number.isFinite(parsedDuration) || parsedDuration <= 0) {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_INVALID",
      parameter: "duration",
      message: "视频时长必须是大于 0 的有限数值，本次未提交上游",
    };
  }
  const configuredDurations = configuredPositiveDurations(config);
  const acceptedDurations = configuredDurations.length > 0
    ? configuredDurations
    : config.protocol_type === "kling_official"
      ? [5, 10]
      : [];
  if (acceptedDurations.length > 0 && !acceptedDurations.includes(parsedDuration)) {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL",
      parameter: "duration",
      message: `当前协议不支持 ${parsedDuration} 秒；可选原生时长：${acceptedDurations.join("/")} 秒`,
      acceptedValues: acceptedDurations,
    };
  }

  if ((params.resolution !== undefined && typeof params.resolution !== "string")
    || (params.resolutionTier !== undefined && typeof params.resolutionTier !== "string")) {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_INVALID",
      parameter: "resolution",
      message: "分辨率格式无效，本次未提交上游",
    };
  }
  const resolution = requestedResolution(params);
  if (resolution.conflict) {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_CONFLICT",
      parameter: "resolution",
      message: "分辨率与分辨率档位不一致，本次未提交上游",
    };
  }
  const resolutionField = String(config.api_protocol_config?.resolution_field || "").trim()
    || (BUILTIN_RESOLUTION_FIELD_PROTOCOLS.has(config.protocol_type) ? "resolution" : "");
  if (resolution.explicit && resolution.value && !resolutionField) {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL",
      parameter: "resolution",
      message: `当前协议未声明分辨率字段，不能安全提交 ${resolution.value}`,
    };
  }

  if (params.negativePrompt !== undefined && typeof params.negativePrompt !== "string") {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_INVALID",
      parameter: "negativePrompt",
      message: "反向提示词格式无效，本次未提交上游",
    };
  }
  const negativePrompt = typeof params.negativePrompt === "string" ? params.negativePrompt.trim() : "";
  const negativePromptField = config.protocol_type === "siliconflow_kling"
    ? "negative_prompt"
    : String(config.api_protocol_config?.negative_prompt_field || "").trim();
  if (negativePrompt && !negativePromptField) {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL",
      parameter: "negativePrompt",
      message: "当前协议不支持反向提示词，本次未提交上游",
    };
  }

  if (params.generateAudio !== undefined && typeof params.generateAudio !== "boolean") {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_INVALID",
      parameter: "generateAudio",
      message: "音轨开关格式无效，本次未提交上游",
    };
  }
  if (params.generateAudio !== undefined && config.api_protocol_config?.supports_generate_audio_toggle !== true) {
    return {
      status: 422,
      code: "VIDEO_PARAMETER_UNSUPPORTED_BY_PROTOCOL",
      parameter: "generateAudio",
      message: "当前协议不支持音轨开关，本次未提交上游",
    };
  }

  return null;
}

export function assertVideoParameterContract(config: VideoModelConfig, params: VideoGenerateParams): void {
  const issue = validateVideoParameterContract(config, params);
  if (issue) throw new VideoParameterContractError(issue);
}

// ─── SiliconFlow Kling 适配器 ────────────────────────
function siliconFlowError(data: Record<string, unknown>, fallback: string): string {
  const error = data.error;
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error && typeof error === "object" && !Array.isArray(error)) {
    const record = error as Record<string, unknown>;
    const message = safeStr(record.message) || safeStr(record.msg) || safeStr(record.code);
    if (message) return message;
  }
  return safeStr(data.message) || safeStr(data.reason) || fallback;
}

function siliconFlowVideoUrl(data: Record<string, unknown>): string {
  const results = Array.isArray(data.results) ? data.results : [];
  for (const item of results) {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const url = safeStr((item as Record<string, unknown>).url);
      if (url) return url;
    }
  }
  return secureSkillVideoUrl(data);
}

async function submitSiliconFlowVideo(
  config: VideoModelConfig,
  params: VideoGenerateParams,
  body: Record<string, unknown>,
  provider: "Kling" | "Vidu",
): Promise<VideoTaskResult> {
  const providerRequestKey = secureSkillProviderRequestKey(params);
  const acknowledgement = await videoSubmitOnce(config.api_endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...secureSkillIdempotencyHeaders(providerRequestKey),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!acknowledgement) {
    return videoSubmissionUnknown(secureSkillSubmissionReceipt(config.api_endpoint, providerRequestKey));
  }

  const { resp, data } = acknowledgement;
  const submissionReceipt = secureSkillSubmissionReceipt(config.api_endpoint, providerRequestKey, acknowledgement);
  const taskId = secureSkillTaskIdFromBody(data)
    || secureSkillTaskIdFromLocation(resp.headers.get("Location"), config.api_endpoint, ["generations"]);
  if (!taskId) return videoSubmissionWithoutTask(resp, data, `SiliconFlow ${provider}`, submissionReceipt);

  const status = secureSkillStatus(String(data.status || secureSkillGet(data, "data.status") || "queued"));
  const videoUrl = siliconFlowVideoUrl(data);
  if (status === "success" && !videoUrl) {
    return { taskId, status: "processing", progress: extractVideoTaskProgress(data) };
  }
  return {
    taskId,
    status,
    videoUrl: status === "success" ? videoUrl : undefined,
    error: status === "failed" ? siliconFlowError(data, `${provider} 视频生成失败`) : undefined,
    progress: extractVideoTaskProgress(data),
  };
}

async function pollSiliconFlowVideo(
  config: VideoModelConfig,
  taskId: string,
  provider: "Kling" | "Vidu",
): Promise<VideoTaskResult> {
  const pollUrl = `${config.api_endpoint.replace(/\/+$/u, "")}/${encodeURIComponent(taskId)}`;
  let resp: Response;
  try {
    resp = await fetch(pollUrl, {
      method: "GET",
      headers: { "Authorization": `Bearer ${config.api_key}`, "Accept": "application/json" },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    return {
      taskId,
      status: "processing",
      progress: null,
      error: `${provider} 状态查询暂时中断，正在自动重试: ${String((error as Error)?.message || "network error").slice(0, 160)}`,
    };
  }

  const data = await safeParseJson(resp);
  if (resp.status === 429 || resp.status >= 500) {
    return {
      taskId,
      status: "processing",
      progress: null,
      error: `${provider} 状态接口暂时异常（HTTP ${resp.status}），正在重试`,
    };
  }
  if (!resp.ok) {
    return {
      taskId,
      status: "failed",
      progress: 0,
      error: siliconFlowError(data, `${provider} 状态查询失败（HTTP ${resp.status}）`).slice(0, 300),
    };
  }

  const rawStatus = data.status || secureSkillGet(data, "data.status");
  if (!rawStatus && data.error) {
    return { taskId, status: "failed", progress: 0, error: siliconFlowError(data, `${provider} 视频生成失败`) };
  }
  const status = secureSkillStatus(String(rawStatus || "processing"));
  const videoUrl = siliconFlowVideoUrl(data);
  if (status === "success" && !videoUrl) {
    return {
      taskId,
      status: "processing",
      progress: extractVideoTaskProgress(data),
      error: `SiliconFlow ${provider} 已完成渲染，正在等待视频 URL`,
    };
  }
  return {
    taskId,
    status,
    videoUrl: status === "success" ? videoUrl : undefined,
    error: status === "failed" ? siliconFlowError(data, `${provider} 视频生成失败`) : undefined,
    progress: extractVideoTaskProgress(data),
  };
}

async function generateSiliconFlowKling(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const protocolConfig = config.api_protocol_config || {};
  const body: Record<string, unknown> = {
    prompt: params.prompt,
    duration: Number(params.duration ?? config.duration_seconds ?? 5),
    aspect_ratio: params.aspectRatio || "16:9",
  };
  if (params.imageUrl) body.image = params.imageUrl;
  if (params.lastFrameUrl) body.tail_image = params.lastFrameUrl;
  if (params.negativePrompt) body.negative_prompt = params.negativePrompt;
  const resolution = requestedResolution(params).value;
  const resolutionField = String(protocolConfig.resolution_field || "").trim();
  if (resolution && resolutionField) body[resolutionField] = resolution;
  if (params.generateAudio !== undefined) {
    body[String(protocolConfig.generate_audio_field || "generate_audio")] = params.generateAudio;
  }

  return submitSiliconFlowVideo(config, params, body, "Kling");
}

async function pollSiliconFlowKling(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  return pollSiliconFlowVideo(config, taskId, "Kling");
}

// ─── SiliconFlow Vidu 适配器 ─────────────────────────
async function generateSiliconFlowVidu(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const body: Record<string, unknown> = {
    prompt: params.prompt,
    duration: params.duration || config.duration_seconds || 8,
    aspect_ratio: params.aspectRatio || "16:9",
  };
  if (params.imageUrl) body.image = params.imageUrl;
  if (params.lastFrameUrl) body.tail_image = params.lastFrameUrl;

  return submitSiliconFlowVideo(config, params, body, "Vidu");
}

async function pollSiliconFlowVidu(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  return pollSiliconFlowVideo(config, taskId, "Vidu");
}

// ─── OpenAI兼容格式适配器 ───────────────────────────
async function generateOpenAICompatible(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const modelName = config.model_name || config.id;
  // 优先使用前端传递的像素分辨率(如"1280x720")，否则根据aspectRatio映射
  const sizeFromResolution = params.resolution || "";
  const sizeFallback: Record<string, string> = {
    "16:9": "1280x720",
    "9:16": "720x1280",
    "1:1": "720x720",
    "4:3": "960x720",
    "3:4": "720x960",
  };
  const size = sizeFromResolution || sizeFallback[params.aspectRatio || "16:9"] || "1280x720";
  const body: Record<string, unknown> = {
    model: modelName,
    prompt: params.prompt,
    size,
    duration: params.duration || config.duration_seconds || 5,
    aspect_ratio: params.aspectRatio || "16:9",
  };
  if (params.imageUrl) body.image_url = params.imageUrl;
  if (params.lastFrameUrl) body.last_frame_url = params.lastFrameUrl;
  if (params.referenceImageUrl) body.reference_image_url = params.referenceImageUrl;

  const resp = await fetch(config.api_endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`API ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = await resp.json();

  // 兼容两种响应格式
  // 标准OpenAI格式: { id, status, data: [...] }
  // 代理统一格式: { code: 200, data: { task_id, task_status, ... } }
  if (data.code !== undefined && data.data) {
    const taskData = data.data;
    if (data.code !== 200 && data.code !== 0) {
      throw new Error(data.message || "API返回错误");
    }
    const status = mapUnifiedStatus(taskData.task_status);
    return {
      taskId: taskData.task_id || taskData.id || "",
      status,
      videoUrl: taskData.video_url || taskData.url || "",
      error: status === "failed"
        ? (taskData.error?.message || taskData.error || data.message || "生成失败")
        : undefined,
    };
  }

  // 标准OpenAI格式
  const status = mapUnifiedStatus(data.status);
  return {
    taskId: data.id || data.task_id || "",
    status,
    videoUrl: data.data?.[0]?.url || data.output?.url || data.video_url || "",
    error: status === "failed"
      ? (data.error?.message || data.error || data.message || "生成失败")
      : undefined,
  };
}

async function pollOpenAICompatible(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const baseUrl = config.api_endpoint.replace(/\/v1(?:\/.*)?$/, "");
  const pollUrl = `${baseUrl}/v1/video/generations/${taskId}`;

  const resp = await fetch(pollUrl, {
    headers: { "Authorization": `Bearer ${config.api_key}` },
  });

  if (resp.status === 429) {
    return {
      taskId,
      status: "processing",
      progress: null,
      error: "上游状态查询限流（HTTP 429），正在自动重试",
    };
  }
  if (!resp.ok) throw new Error(`Poll failed: ${resp.status}`);

  const data = await resp.json();

  // 兼容代理统一格式
  if (data.code !== undefined && data.data) {
    const taskData = data.data;
    if (data.code !== 200 && data.code !== 0) {
      return { taskId, status: "failed", error: data.message || "查询失败" };
    }
    const status = mapUnifiedStatus(taskData.task_status);
    if (status === "success") {
      return { taskId, status: "success", videoUrl: taskData.video_url || taskData.url || "" };
    }
    if (status === "failed") {
      return { taskId, status: "failed", error: taskData.error?.message || taskData.error || data.message || "生成失败" };
    }
    return { taskId, status: "processing" };
  }

  // 标准OpenAI格式
  const status = mapUnifiedStatus(data.status);
  if (status === "success") {
    return { taskId, status: "success", videoUrl: data.data?.[0]?.url || data.output?.url || "" };
  }
  if (status === "failed") {
    return { taskId, status: "failed", error: data.error?.message || data.error || data.message || "生成失败" };
  }
  return { taskId, status: "processing" };
}

// ─── Grok视频适配器（同步模式，通过chat/completions）────────
// 实测：云雾AI的grok-video-3走chat/completions端点
// 特点：同步等待1-3分钟，直接在choices[0].message.content中返回视频URL（Markdown格式）
async function generateGrokVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const modelName = config.model_name || config.id;
  // 通过chat/completions端点提交，同步等待视频生成
  const chatEndpoint = config.api_endpoint.replace(/\/v1\/video\/generations/, "/v1/chat/completions");

  const body: Record<string, unknown> = {
    model: modelName,
    messages: [{ role: "user", content: params.prompt }],
    stream: false,
    aspect_ratio: params.aspectRatio || "16:9",
    size: params.resolution || "",
    duration: params.duration || config.duration_seconds || 10,
  };
  if (params.imageUrl) {
    let content = `${params.prompt}\n首帧图片: ${params.imageUrl}`;
    if (params.lastFrameUrl) content += `\n尾帧图片: ${params.lastFrameUrl}`;
    if (params.referenceImageUrl) content += `\n风格参考: ${params.referenceImageUrl}`;
    body.messages = [{ role: "user", content }];
  } else if (params.referenceImageUrl) {
    body.messages = [{ role: "user", content: `${params.prompt}\n风格参考: ${params.referenceImageUrl}` }];
  }

  const resp = await fetch(chatEndpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Grok Video API ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = await resp.json();

  // 检查是否有generated_assets（异步模式fallback）
  const assets = data.generated_assets;
  if (assets && assets.task_id) {
    return {
      taskId: assets.task_id,
      status: "processing",
      contentUrl: assets.content_url || assets.url || "",
      videoUrl: assets.video_url || "",
    };
  }

  // 同步模式：从content中提取视频URL
  const content = data.choices?.[0]?.message?.content || "";
  if (content) {
    // 检查是否包含错误信息
    if (content.includes("失败") || content.includes("错误") || content.includes("error")) {
      return {
        taskId: data.id || "",
        status: "failed",
        error: content.slice(0, 200),
      };
    }

    // 从Markdown中提取视频URL: [点击下载视频](URL) 或 ![](URL)
    const videoUrlMatch = content.match(/\[点击下载视频\]\(([^)]+\.mp4)\)/) ||
                          content.match(/\[.*?下载.*?\]\(([^)]+\.mp4)\)/) ||
                          content.match(/(https?:\/\/[^\s)]+\.mp4)/);
    const videoUrl = videoUrlMatch ? videoUrlMatch[1] : "";

    if (videoUrl) {
      return {
        taskId: data.id || "",
        status: "success",
        videoUrl,
      };
    }

    // 可能还在生成中（包含进度信息）
    if (content.includes("当前进度") || content.includes("progress")) {
      return {
        taskId: data.id || "",
        status: "processing",
        error: "视频生成中，请稍后重试",
      };
    }

    // 包含视频链接但不是.mp4格式
    const anyUrlMatch = content.match(/(https?:\/\/[^\s)]+)/);
    if (anyUrlMatch) {
      return {
        taskId: data.id || "",
        status: "success",
        videoUrl: anyUrlMatch[1],
      };
    }
  }

  // 没有有效内容
  return {
    taskId: data.id || "",
    status: "processing",
    error: "未收到视频生成结果，请稍后重试",
  };
}

async function pollGrokVideo(config: VideoModelConfig, taskId: string, contentUrl?: string): Promise<VideoTaskResult> {
  // Grok视频同步模式不需要轮询
  // 如果走到这里说明是异步fallback，使用content_url轮询
  // 如果有contentUrl，复用unified_video的轮询逻辑查询视频状态
  if (contentUrl) {
    return pollUnifiedVideo(config, taskId, contentUrl);
  }
  // 没有contentUrl时，无法查询，返回processing等待
  return { taskId, status: "processing", error: "Grok视频异步模式，等待content_url轮询" };
}

// ─── 视频统一格式适配器（异步模式，通过chat/completions）────────
// 实测：云雾AI/向量引擎的veo系列走chat/completions端点
// 特点：立即返回task_id + content_url，需轮询content_url获取视频
async function generateUnifiedVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const modelName = config.model_name || config.id;
  // 通过chat/completions端点提交
  const chatEndpoint = config.api_endpoint.replace(/\/v1\/video\/generations/, "/v1/chat/completions");

  const body: Record<string, unknown> = {
    model: modelName,
    messages: [{ role: "user", content: params.prompt }],
    stream: false,
    aspect_ratio: params.aspectRatio || "16:9",
    size: params.resolution || "",
  };
  if (params.imageUrl) {
    let content = `${params.prompt}\n参考图片: ${params.imageUrl}`;
    if (params.lastFrameUrl) content += `\n尾帧图片: ${params.lastFrameUrl}`;
    if (params.referenceImageUrl) content += `\n风格参考: ${params.referenceImageUrl}`;
    body.messages = [{ role: "user", content }];
  } else if (params.referenceImageUrl) {
    body.messages = [{ role: "user", content: `${params.prompt}\n风格参考: ${params.referenceImageUrl}` }];
  }

  const resp = await fetch(chatEndpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Video API ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = await resp.json();

  // 检查是否有generated_assets（异步模式的标准响应）
  const assets = data.generated_assets;
  if (assets && assets.task_id) {
    return {
      taskId: assets.task_id,
      status: "processing",
      contentUrl: assets.content_url || assets.url || "",
      videoUrl: assets.video_url || "",
    };
  }

  // 同步模式fallback：content中包含视频URL
  const content = data.choices?.[0]?.message?.content || "";
  if (content) {
    if (content.includes("失败") || content.includes("错误") || content.includes("error")) {
      return {
        taskId: data.id || "",
        status: "failed",
        error: content.slice(0, 200),
      };
    }

    const videoUrlMatch = content.match(/\[点击下载视频\]\(([^)]+\.mp4)\)/) ||
                          content.match(/(https?:\/\/[^\s)]+\.mp4)/);
    if (videoUrlMatch) {
      return {
        taskId: data.id || "",
        status: "success",
        videoUrl: videoUrlMatch[1],
      };
    }

    // 检查是否是任务提交成功的文本
    const taskIdMatch = content.match(/task_id:\s*(task_\S+)/);
    if (taskIdMatch) {
      const contentUrlMatch = content.match(/content_url:\s*(https?:\/\/\S+)/);
      return {
        taskId: taskIdMatch[1],
        status: "processing",
        contentUrl: contentUrlMatch ? contentUrlMatch[1] : "",
      };
    }
  }

  // 未知响应格式
  return {
    taskId: data.id || "",
    status: "processing",
    error: "未收到有效的任务信息",
  };
}

async function pollUnifiedVideo(config: VideoModelConfig, taskId: string, contentUrl?: string): Promise<VideoTaskResult> {
  const headers: Record<string, string> = {
    "Authorization": `Bearer ${config.api_key}`,
    "Accept": "application/json",
  };

  const toRecord = (value: unknown): Record<string, unknown> | null => (
    value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null
  );
  const toText = (value: unknown) => typeof value === "string" ? value.trim() : "";
  const toProgress = (value: unknown): number | null => {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };
  const extractError = (data: Record<string, unknown>, fallback: string) => {
    const nestedError = toRecord(data.error);
    const nestedData = toRecord(data.data);
    const nestedDataError = toRecord(nestedData?.error);
    return toText(data.error)
      || toText(nestedError?.message)
      || toText(data.error_message)
      || toText(data.message)
      || toText(nestedData?.error)
      || toText(nestedDataError?.message)
      || toText(nestedData?.error_message)
      || toText(nestedData?.message)
      || fallback;
  };
  const parseSnapshot = (raw: Record<string, unknown>): VideoTaskResult | null => {
    const nested = toRecord(raw.data);
    const payload = nested || raw;
    const detail = toRecord(payload.detail) || toRecord(raw.detail);
    const output = toRecord(payload.output) || toRecord(raw.output);
    const video = toRecord(payload.video) || toRecord(raw.video);
    const result = toRecord(payload.result) || toRecord(raw.result);
    const rawStatus = toText(payload.status)
      || toText(payload.task_status)
      || toText(payload.state)
      || toText(raw.status)
      || toText(raw.task_status)
      || toText(raw.state);
    const status = rawStatus.toLowerCase();
    const videoUrl = toText(payload.video_url)
      || toText(payload.videoUrl)
      || toText(payload.url)
      || toText(payload.video)
      || toText(output?.url)
      || toText(output?.video_url)
      || toText(video?.video_url)
      || toText(video?.url)
      || toText(result?.video_url)
      || toText(result?.url)
      || toText(raw.video_url)
      || toText(raw.videoUrl)
      || toText(raw.url);
    const progress = toProgress(payload.progress ?? detail?.progress_pct ?? raw.progress);
    const successStatuses = new Set([
      "completed", "success", "succeeded", "succeed", "done",
      "video_generation_completed", "video_upsampling_completed",
    ]);
    const failedStatuses = new Set([
      "failed", "error", "cancelled", "canceled", "expired", "terminated",
      "video_generation_failed", "video_upsampling_failed",
    ]);

    if (successStatuses.has(status)) {
      if (!videoUrl) {
        return {
          taskId,
          status: "processing",
          progress: null,
          error: "上游已生成成功，正在等待播放地址",
        };
      }
      return { taskId, status: "success", videoUrl, progress: progress ?? 1 };
    }
    if (failedStatuses.has(status)) {
      return { taskId, status: "failed", error: extractError(raw, `视频生成失败（${rawStatus || "未知状态"}）`) };
    }
    if (videoUrl) return { taskId, status: "success", videoUrl, progress: progress ?? 1 };

    const code = toText(raw.code).toLowerCase();
    if (code && !["0", "200", "ok", "success"].includes(code)) {
      return { taskId, status: "failed", error: extractError(raw, `上游返回错误：${code}`) };
    }
    if (status) {
      const queued = ["queued", "pending", "waiting", "submitted", "created", "initializing"]
        .some((candidate) => status.includes(candidate));
      return {
        taskId,
        status: queued && !progress ? "queued" : "processing",
        progress,
        error: extractError(raw, queued ? "上游已接收任务，正在排队" : "上游正在生成视频"),
      };
    }
    return null;
  };
  const isPrivateQueryHost = (hostname: string) => {
    const host = hostname.toLowerCase();
    if (host === "localhost" || host === "0.0.0.0" || host === "::1" || host.endsWith(".local")) return true;
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
    const match = host.match(/^172\.(\d+)\./);
    if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return true;
    return !host.includes(".");
  };

  // 跟踪轮询失败次数，连续多策略返回task_not_exist则判定为任务丢失
  let taskNotExistCount = 0;
  let transientQueryError = "";

  // 策略1: 优先使用contentUrl/queryUrl（代理平台返回的查询URL）
  // 仅替换代理返回的内网地址；公网查询地址必须原样保留。
  if (contentUrl) {
    try {
      const apiBaseHost = new URL(config.api_endpoint).host;
      let fixedUrl = contentUrl;
      try {
        const urlObj = new URL(contentUrl);
        if (urlObj.host !== apiBaseHost && isPrivateQueryHost(urlObj.hostname)) {
          urlObj.host = apiBaseHost;
          fixedUrl = urlObj.toString();
        }
      } catch { /* URL解析失败，使用原始URL */ }

      const resp = await fetch(fixedUrl, { headers, signal: AbortSignal.timeout(15000) });
      const data = await resp.json().catch(() => ({})) as Record<string, unknown>;
      if (resp.ok) {
        const code = toText(data.code).toLowerCase();
        if (code === "task_not_exist" || code === "invalid_relay_mode") {
          taskNotExistCount++;
        } else {
          const snapshot = parseSnapshot(data);
          if (snapshot) return snapshot;
        }
      } else if ([401, 402, 403].includes(resp.status)) {
        return { taskId, status: "failed", error: extractError(data, `上游拒绝查询（HTTP ${resp.status}）`) };
      } else if (resp.status === 404) {
        taskNotExistCount++;
      } else {
        transientQueryError = extractError(data, `上游查询暂时异常（HTTP ${resp.status}）`);
      }
    } catch (error) {
      transientQueryError = error instanceof Error ? error.message : "上游查询地址暂时不可用";
    }
  }

  // 策略2: 通过代理平台的 /v1/videos/{taskId} 查询
  const baseUrl = config.api_endpoint.replace(/\/v1(?:\/.*)?$/, "");
  const pollUrl = `${baseUrl}/v1/videos/${taskId}`;

  try {
    const resp = await fetch(pollUrl, { headers, signal: AbortSignal.timeout(15000) });
    const data = await resp.json().catch(() => ({})) as Record<string, unknown>;
    if (resp.ok) {
      const code = toText(data.code).toLowerCase();
      if (code === "task_not_exist" || code === "invalid_relay_mode") {
        taskNotExistCount++;
      } else {
        const snapshot = parseSnapshot(data);
        if (snapshot) return snapshot;
      }
    } else if ([401, 402, 403].includes(resp.status)) {
      return { taskId, status: "failed", error: extractError(data, `上游拒绝查询（HTTP ${resp.status}）`) };
    } else if (resp.status === 404) {
      taskNotExistCount++;
    } else {
      transientQueryError = extractError(data, `上游状态接口暂时异常（HTTP ${resp.status}）`);
    }
  } catch (error) {
    transientQueryError = error instanceof Error ? error.message : "上游状态接口暂时不可用";
  }

  // 策略3: 通过runwayml格式查询（部分代理平台支持）
  try {
    const runwayUrl = `${baseUrl}/runwayml/v1/tasks/${taskId}`;
    const resp = await fetch(runwayUrl, { headers, signal: AbortSignal.timeout(15000) });
    const data = await resp.json().catch(() => ({})) as Record<string, unknown>;
    if (resp.ok) {
      const status = toText(data.status) || toText(data.state);
      if (toText(data.error) === "task_not_exist" || (toText(data.id) === "" && status === "failed")) {
        taskNotExistCount++;
      } else {
        const snapshot = parseSnapshot(data);
        if (snapshot) return snapshot;
      }
    } else if ([401, 402, 403].includes(resp.status)) {
      return { taskId, status: "failed", error: extractError(data, `上游拒绝查询（HTTP ${resp.status}）`) };
    } else if (resp.status === 404) {
      taskNotExistCount++;
    } else {
      transientQueryError = extractError(data, `备用状态接口暂时异常（HTTP ${resp.status}）`);
    }
  } catch (error) {
    transientQueryError = error instanceof Error ? error.message : "备用状态接口暂时不可用";
  }

  // 多个策略都返回 task_not_exist → 说明任务在上游不存在，立即失败
  // "上游终止我终止"——不需要傻等超时，快速反馈给用户
  if (taskNotExistCount >= 2) {
    return {
      taskId,
      status: "failed",
      error: "上游平台无法查询任务状态（task_not_exist），视频可能未成功提交。请更换模型或稍后重试。"
    };
  }

  // 不把未知响应伪装成“排队中”；保留任务并把真实查询异常反馈给前端。
  return {
    taskId,
    status: "processing",
    progress: null,
    error: transientQueryError || "尚未取得上游任务状态，系统正在继续查询",
  };
}

// ─── 可灵原生协议（兼容旧数据）────────────────────────
async function generateKling(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  return generateSiliconFlowKling(config, params);
}

async function pollKling(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  return pollSiliconFlowKling(config, taskId);
}

// ─── 可灵官方协议（云雾AI中转 /kling/v1/videos/text2video）────────
// 实测：云雾AI支持可灵官方API格式，提交走 /kling/v1/videos/text2video，轮询同路径+task_id
// 参数格式：{prompt, cfg_scale, mode:"std"|"pro", duration:"5"|"10", aspect_ratio}
// 返回格式：{data: {task_id, task_status:"submitted"|"processing"|"succeed"|"failed", task_result:{videos:[{url,duration}]}}}
async function generateKlingOfficial(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  // 直接使用数据库中配置的api_endpoint作为提交URL
  // text2video: https://yunwu.ai/kling/v1/videos/text2video
  // image2video: https://yunwu.ai/kling/v1/videos/image2video
  const submitUrl = config.api_endpoint;

  // 可灵官方API参数
  const protocolConfig = config.api_protocol_config || {};
  const durationSec = Number(params.duration ?? config.duration_seconds ?? 10);
  // mode根据model_name判断：kling-video-pro=专业版，其他=标准版
  const mode = (config.model_name || "").includes("pro") ? "pro" : "std";

  const body: Record<string, unknown> = {
    prompt: params.prompt,
    cfg_scale: 0.5,
    mode,
    duration: String(durationSec),
    aspect_ratio: params.aspectRatio || "16:9",
  };

  // 图生视频支持
  if (params.imageUrl) {
    body.image = params.imageUrl;
    body.image_type = "url";
  }
  // 可灵支持尾帧图（首尾帧控制）
  if (params.lastFrameUrl) {
    body.tail_image = params.lastFrameUrl;
    body.tail_image_type = "url";
  }
  // 参考图（风格参考）
  if (params.referenceImageUrl) {
    body.reference_image = params.referenceImageUrl;
    body.reference_image_type = "url";
  }
  const resolution = requestedResolution(params).value;
  const resolutionField = String(protocolConfig.resolution_field || "").trim();
  if (resolution && resolutionField) body[resolutionField] = resolution;
  const negativePromptField = String(protocolConfig.negative_prompt_field || "").trim();
  if (params.negativePrompt && negativePromptField) body[negativePromptField] = params.negativePrompt;
  if (params.generateAudio !== undefined) {
    body[String(protocolConfig.generate_audio_field || "generate_audio")] = params.generateAudio;
  }

  const resp = await fetch(submitUrl, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Kling官方API ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = await resp.json();

  // 检查上游错误（HTTP 200也可能含错误）
  const errMsg = data.error?.message || data.error?.msg ||
                 (typeof data.error === "string" ? data.error : "") ||
                 data.message || "";
  if (errMsg) {
    return {
      taskId: "",
      status: "failed",
      error: `上游错误: ${errMsg.slice(0, 200)}`,
    };
  }

  const taskId = data.data?.task_id || data.task_id || "";
  const taskStatus = data.data?.task_status || data.task_status || "";

  if (!taskId) {
    return {
      taskId: "",
      status: "failed",
      error: "未获取到任务ID，提交可能失败",
    };
  }

  // submitted = 刚提交（排队中）
  const isQueued = ["submitted", "created", "pending"].some(s => taskStatus.toLowerCase().includes(s));
  return {
    taskId,
    status: isQueued ? "queued" : "processing",
  };
}

async function pollKlingOfficial(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  // 轮询路径 = 提交路径 + /{taskId}
  // text2video → https://yunwu.ai/kling/v1/videos/text2video/{taskId}
  // image2video → https://yunwu.ai/kling/v1/videos/image2video/{taskId}
  const pollUrl = `${config.api_endpoint}/${taskId}`;

  const resp = await fetch(pollUrl, {
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Accept": "application/json",
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!resp.ok) {
    throw new Error(`Kling轮询失败: ${resp.status}`);
  }

  const data = await resp.json();

  // 检查错误
  const errMsg = data.error?.message || data.error?.msg ||
                 (typeof data.error === "string" ? data.error : "");
  if (errMsg) {
    return { taskId, status: "failed", error: `上游错误: ${errMsg.slice(0, 200)}` };
  }

  const taskStatus = (data.data?.task_status || data.task_status || "").toLowerCase();
  const taskMsg = data.data?.task_status_msg || "";

  // 成功
  if (taskStatus === "succeed") {
    const videos = data.data?.task_result?.videos || [];
    const videoUrl = videos[0]?.url || "";
    if (videoUrl) {
      return { taskId, status: "success", videoUrl };
    }
    return { taskId, status: "failed", error: "视频生成成功但未返回URL" };
  }

  // 失败
  if (taskStatus === "failed") {
    return { taskId, status: "failed", error: taskMsg || "视频生成失败" };
  }

  // 排队中
  if (["submitted", "created", "pending"].some(s => taskStatus.includes(s))) {
    return { taskId, status: "queued" };
  }

  // 渲染中
  return { taskId, status: "processing" };
}

// ─── Runway 适配器 ──────────────────────────────────
function configuredProtocolPollUrl(
  config: VideoModelConfig,
  taskId: string,
  defaultPath: (endpoint: URL) => string,
): string {
  const endpoint = new URL(config.api_endpoint);
  const configuredPath = String(config.api_protocol_config?.poll_path || "").trim();
  const template = configuredPath || defaultPath(endpoint);
  const withTaskId = template.replace(/\{(?:id|task_id)\}/giu, encodeURIComponent(taskId));
  if (/^https?:\/\//iu.test(withTaskId)) return withTaskId;
  if (withTaskId.startsWith("/")) return new URL(withTaskId, endpoint.origin).toString();

  const endpointDirectory = endpoint.pathname.endsWith("/")
    ? endpoint.pathname
    : endpoint.pathname.replace(/\/[^/]*$/u, "/");
  return new URL(`${endpointDirectory}${withTaskId}`, endpoint.origin).toString();
}

function runwayPollUrl(config: VideoModelConfig, taskId: string): string {
  return configuredProtocolPollUrl(config, taskId, endpoint => {
    const submitPath = endpoint.pathname.replace(/\/+$/u, "");
    const terminalSubmitPath = /\/(?:image_to_video|text_to_video|video_to_video)$/iu;
    if (terminalSubmitPath.test(submitPath)) {
      return `${submitPath.replace(terminalSubmitPath, "")}/tasks/{id}`;
    }
    const versionPrefix = submitPath.match(/^(.*\/v\d+)(?:\/.*)?$/iu)?.[1];
    return `${versionPrefix || submitPath}/tasks/{id}`;
  });
}

function replicatePollUrl(config: VideoModelConfig, taskId: string): string {
  return configuredProtocolPollUrl(
    config,
    taskId,
    endpoint => `${endpoint.pathname.replace(/\/+$/u, "")}/{id}`,
  );
}

async function generateRunway(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const body: Record<string, unknown> = {
    promptText: params.prompt,
    model: config.model_name || config.id,
    duration: params.duration || config.duration_seconds || 5,
    ratio: params.aspectRatio || "16:9",
  };
  if (params.imageUrl) body.promptImage = params.imageUrl;
  if (params.lastFrameUrl) body.lastFrameImage = params.lastFrameUrl;
  if (params.referenceImageUrl) body.referenceImage = params.referenceImageUrl;

  const resp = await fetch(config.api_endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "X-Runway-Version": "2024-11-06",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Runway API ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = await resp.json();
  return { taskId: data.id || "", status: "processing" };
}

async function pollRunway(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const resp = await fetch(runwayPollUrl(config, taskId), {
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "X-Runway-Version": "2024-11-06",
    },
  });

  if (resp.status === 429) {
    return { taskId, status: "processing", progress: null, error: "Runway 状态查询限流（HTTP 429），正在自动重试" };
  }
  if (!resp.ok) throw new Error(`Poll failed: ${resp.status}`);

  const data = await resp.json();
  const status = data.status;

  if (status === "SUCCEEDED") {
    return { taskId, status: "success", videoUrl: data.output?.[0] || "" };
  }
  if (["FAILED", "CANCELED", "CANCELLED"].includes(status)) {
    return { taskId, status: "failed", error: data.error || "生成失败" };
  }
  return { taskId, status: "processing" };
}

// ─── Replicate 适配器 ──────────────────────────────
async function generateReplicate(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const protocolConfig = config.api_protocol_config || {};
  const input: Record<string, unknown> = {
    prompt: params.prompt,
    image: params.imageUrl || undefined,
    aspect_ratio: params.aspectRatio || "16:9",
    duration: Number(params.duration ?? config.duration_seconds ?? 5),
  };
  if (params.lastFrameUrl) input.last_frame_image = params.lastFrameUrl;
  if (params.referenceImageUrl) input.reference_image = params.referenceImageUrl;
  const resolution = requestedResolution(params).value;
  const resolutionField = String(protocolConfig.resolution_field || "").trim();
  if (resolution && resolutionField) input[resolutionField] = resolution;
  const negativePromptField = String(protocolConfig.negative_prompt_field || "").trim();
  if (params.negativePrompt && negativePromptField) input[negativePromptField] = params.negativePrompt;
  if (params.generateAudio !== undefined) {
    input[String(protocolConfig.generate_audio_field || "generate_audio")] = params.generateAudio;
  }

  const body = {
    version: config.model_name || config.id,
    input,
  };

  const resp = await fetch(config.api_endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Token ${config.api_key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Replicate API ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = await resp.json();
  return { taskId: data.id || "", status: "processing" };
}

async function pollReplicate(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const resp = await fetch(replicatePollUrl(config, taskId), {
    headers: { "Authorization": `Token ${config.api_key}` },
  });

  if (resp.status === 429) {
    return { taskId, status: "processing", progress: null, error: "Replicate 状态查询限流（HTTP 429），正在自动重试" };
  }
  if (!resp.ok) throw new Error(`Poll failed: ${resp.status}`);

  const data = await resp.json();
  const status = data.status;

  if (status === "succeeded") {
    const output = Array.isArray(data.output) ? data.output[0] : data.output;
    return { taskId, status: "success", videoUrl: output || "" };
  }
  if (status === "failed" || status === "canceled" || status === "cancelled") {
    return { taskId, status: "failed", error: data.error || "生成失败" };
  }
  return { taskId, status: "processing" };
}

// ─── 工具函数 ──────────────────────────────────────
function mapUnifiedStatus(status: unknown): "processing" | "success" | "failed" {
  const normalized = String(status || "").trim().toLowerCase();
  if (["success", "completed", "succeeded"].includes(normalized)) return "success";
  if (["failed", "error", "cancelled", "canceled", "terminated"].includes(normalized)) return "failed";
  return "processing";
}

// ─── Veo NewAPI 适配器（OpenClaw等中转站） ─────────────────
/**
 * Veo NewAPI 协议
 * 提交：POST /v1/videos  {model, prompt, size, duration, images, metadata}
 * 轮询：GET /v1/videos/{task_id}
 * 返回：{id/task_id, status:"in_progress"|"completed"|"failed", progress:0-100, video_url}
 * 支持模型：veo_3_1, veo_3_1-4K, veo_3_1-fast, veo_3_1-fast-4K, veo_3_1-lite, veo_3_1-lite-4K
 */
async function generateVeoNewAPI(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const baseUrl = config.api_endpoint.replace(/\/v1\/?$/, "");
  const submitUrl = `${baseUrl}/v1/videos`;

  // 构建size参数：根据aspect_ratio映射到像素分辨率
  const ratio = params.aspectRatio || "16:9";
  const sizeFromResolution = params.resolution || "";
  let size: string;
  if (sizeFromResolution) {
    size = sizeFromResolution;
  } else if (ratio === "16:9") {
    size = "1280x720";
  } else if (ratio === "9:16") {
    size = "720x1280";
  } else if (ratio === "1:1") {
    size = "720x720";
  } else if (ratio === "4:3") {
    size = "960x720";
  } else if (ratio === "3:4") {
    size = "720x960";
  } else {
    size = "1280x720";
  }
  const orientation = ratio === "16:9" || ratio === "4:3" ? "landscape" : ratio === "9:16" || ratio === "3:4" ? "portrait" : "square";

  const durationValue = params.duration || config.duration_seconds || 8;
  const body: Record<string, unknown> = {
    model: config.model_name || "veo_3_1-fast",
    prompt: params.prompt,
    size,
    duration: durationValue,
    retry_times: 3,
    metadata: {
      aspect_ratio: params.aspectRatio || "16:9",
      orientation,
      enhance_prompt: true,
    },
  };

  // 图片输入（openclaw 使用 image 字段）
  if (params.imageUrl) {
    body.image = params.imageUrl;
  }
  // 尾帧图
  if (params.lastFrameUrl) {
    body.last_frame_image = params.lastFrameUrl;
  }
  // 参考图（风格参考）
  if (params.referenceImageUrl) {
    body.reference_image = params.referenceImageUrl;
  }

  const resp = await fetch(submitUrl, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    let errMsg = `Veo NewAPI ${resp.status}: ${errText.slice(0, 300)}`;
    try {
      const errJson = JSON.parse(errText);
      if (errJson.message) errMsg = errJson.message;
      if (errJson.error?.message) errMsg = errJson.error.message;
    } catch { /* ignore */ }
    throw new Error(errMsg);
  }

  const data = await resp.json() as Record<string, unknown>;

  // 提取 task_id（可能在不同字段）
  const taskId = (data.id as string) || (data.task_id as string) || ((data.data as Record<string, unknown>)?.id as string);
  if (!taskId) {
    const errMsg = (data as Record<string, unknown>).message || (data as Record<string, unknown>).error || JSON.stringify(data).slice(0, 200);
    throw new Error(`Veo NewAPI 未返回task_id: ${errMsg}`);
  }

  const status = (data.status as string) || "in_progress";

  return {
    taskId,
    status: status === "in_progress" || status === "queued" || status === "pending" ? "queued" : "processing",
    progress: (data.progress as number) || null,
  };
}

async function pollVeoNewAPI(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const baseUrl = config.api_endpoint.replace(/\/v1\/?$/, "");
  const pollUrl = `${baseUrl}/v1/videos/${taskId}`;

  const resp = await fetch(pollUrl, {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Accept": "application/json",
    },
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    let errMsg = `Veo NewAPI poll ${resp.status}: ${errText.slice(0, 300)}`;
    try {
      const errJson = JSON.parse(errText);
      if (errJson.message) errMsg = errJson.message;
      if (errJson.code === "task_not_exist") errMsg = "task_not_exist";
    } catch { /* ignore */ }
    throw new Error(errMsg);
  }

  const data = await resp.json() as Record<string, unknown>;
  const status = String(data.status || "").toLowerCase();

  if (status === "completed" || status === "succeeded" || status === "success") {
    // video_url可能在多个位置：顶层、metadata.url、output.media_url/output.video_url
    const videoUrl =
      (data.video_url as string) ||
      ((data.metadata as Record<string, unknown>)?.url as string) ||
      ((data.output as Record<string, unknown>)?.media_url as string) ||
      ((data.output as Record<string, unknown>)?.video_url as string) ||
      (data.media_url as string) ||
      "";
    return {
      taskId,
      status: "success",
      videoUrl,
      progress: (data.progress as number) || 100,
    };
  }

  if (status === "failed" || status === "error" || status === "failure" || status === "terminated" || status === "cancelled") {
    const errorData = data.error as Record<string, unknown> | undefined;
    let errMsg = (errorData?.message as string) || (data.message as string) || "视频生成失败";
    if (status === "terminated" || status === "cancelled") {
      errMsg = errMsg.includes("终止") ? errMsg : `上游已终止任务: ${errMsg}`;
    }
    return {
      taskId,
      status: "failed",
      error: errMsg,
      progress: data.progress as number || null,
    };
  }

  // in_progress / queued / pending / submitted / processing
  const isQueued = status === "queued" || status === "pending" || status === "submitted";
  return {
    taskId,
    status: isQueued ? "queued" : "processing",
    progress: data.progress as number || null,
  };
}

// ─── 高瑞视频专属通道（gaorui_video）──────────────────────────
/**
 * 高瑞视频协议（gaorui_video）
 * 独立专属通道，隔离于通用 openapi_video，确保高瑞平台变更不影响其他平台
 *
 * 提交：POST https://gaorui.cc/v1/videos  {model, prompt, size, seconds, quality, image_url/image_urls}
 * 轮询：GET  https://gaorui.cc/v1/videos/{task_id}
 * 下载：GET  https://gaorui.cc/v1/videos/{task_id}/content（二进制流，降级备用）
 *
 * 模型差异：
 * - grok-imagine-1.0-video：文生/图生，image_urls(数组，可选)，时长6/10/12/16/20秒
 * - grok-imagine-video-1.5-preview：仅图生，image_url(单值，必传)，时长4-15秒
 *
 * 轮询响应格式：
 *   processing: {id, task_id, object, model, status:"processing", progress, created_at}
 *   completed:  {id, task_id, object, model, status:"completed", progress:100, video_url, output:{url}}
 *
 * 设计原则（参照云雾通道隔离保障模式）：
 * 1. 连接预检——快速检测上游可达性，不可达立即反馈
 * 2. 提交重试——3次指数退避，避免网络抖动误判失败
 * 3. 状态严格同步——上游在跑我们就等，上游说成功才成功，上游说失败才失败
 * 4. 下载降级——video_url 优先，output.url 兜底，content 接口最后保障
 * 5. 超时保护——提交60秒，轮询30秒，防止无限挂起
 * 6. 隔离性——高瑞专属代码路径，不影响其他平台
 */

/** 高瑞通道专用日志前缀 */
const GR_LOG = "[高瑞通道]";

function isDeterministicGaoruiModelError(message: string) {
  return /model_not_found|no available channel|unsupported model|model (?:is )?not (?:found|supported)|模型(?:不存在|已下架|不支持)|无可用(?:模型)?通道/i.test(message);
}

function videoSubmissionUnknown(submissionReceipt?: VideoSubmissionReceiptEvidence): VideoTaskResult {
  return {
    taskId: "", status: "processing", progress: null, submissionOutcome: "unknown",
    error: "上游提交结果尚未确认，请保留原任务，暂不要重复生成",
    submissionReceipt,
  };
}

/** Only scalar, nonempty provider IDs are acknowledgements; an object or boolean is not a task. */
function videoSubmissionTaskId(...values: unknown[]): string {
  for (const value of values) {
    const id = typeof value === "string" ? value.trim()
      : typeof value === "number" && Number.isFinite(value) && value > 0 ? String(value) : "";
    if (id && !/[\s\u0000-\u001f\u007f]/u.test(id)) return id;
  }
  return "";
}

type VideoSubmissionResponseMetadata = {
  bodyBytes?: number;
  bodySha256?: string;
  parseState: "json_object" | "json_non_object" | "empty" | "malformed" | "unreadable";
};

/** This helper is used by submission only. It never retries a dispatched POST. */
async function videoSubmitOnce(url: string, init: RequestInit): Promise<{
  resp: Response;
  data: Record<string, unknown>;
  responseMetadata: VideoSubmissionResponseMetadata;
} | null> {
  try {
    const resp = await fetch(url, init);
    let responseText: string;
    try {
      responseText = await resp.text();
    } catch {
      return { resp, data: {}, responseMetadata: { parseState: "unreadable" } };
    }
    const bodyBytes = Buffer.byteLength(responseText, "utf8");
    const bodySha256 = createHash("sha256").update(responseText, "utf8").digest("hex");
    if (!responseText.trim()) {
      return { resp, data: {}, responseMetadata: { bodyBytes, bodySha256, parseState: "empty" } };
    }
    try {
      const parsed: unknown = JSON.parse(responseText);
      const object = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
      return {
        resp,
        data: object ? parsed as Record<string, unknown> : { _raw: parsed },
        responseMetadata: { bodyBytes, bodySha256, parseState: object ? "json_object" : "json_non_object" },
      };
    } catch {
      return { resp, data: {}, responseMetadata: { bodyBytes, bodySha256, parseState: "malformed" } };
    }
  } catch {
    return null;
  }
}

function videoSubmissionWithoutTask(
  resp: Response,
  data: Record<string, unknown>,
  provider: string,
  submissionReceipt?: VideoSubmissionReceiptEvidence,
): VideoTaskResult {
  const nested = data.data && typeof data.data === "object" && !Array.isArray(data.data)
    ? data.data as Record<string, unknown> : {};
  const details = [data, nested].flatMap(record => {
    const error = record.error && typeof record.error === "object" && !Array.isArray(record.error)
      ? record.error as Record<string, unknown> : {};
    return [record.message, record.error, record.detail, record.code, record.status, error.message, error.code, error.type];
  }).filter((value): value is string => typeof value === "string" && value.trim().length > 0).join(": ");
  // Some providers wrap explicit refusals in HTTP 200/503. A generic error/5xx
  // does not establish that generation was rejected and must remain unknown.
  const refused = isDeterministicGaoruiModelError(details)
    || /no[_ ]+(?:available[_ ]+)?accounts?(?:[_ ]+available)?|insufficient[_ ](?:quota|balance|credits)|invalid[_ ](?:api[_ ]?key|request|parameter|argument)|unauthorized|authentication[_ ]error|permission[_ ]denied|content[_ ]policy[_ ]violation|\btask_failed\b|\brejected\b|无可用账号|余额不足|配额不足/iu.test(details);
  if ((resp.status >= 400 && resp.status < 500) || refused) {
    const category = videoRejectionCategory(resp.status, details);
    return {
      taskId: "",
      status: "failed",
      submissionRejection: category,
      refusalEvidence: videoRefusalEvidence(resp.status, details, category),
      error: `${provider}: ${(details || `上游拒绝提交（HTTP ${resp.status}）`).slice(0, 300)}`,
      submissionReceipt,
    };
  }
  return videoSubmissionUnknown(submissionReceipt);
}

const SECURE_SKILL_RECEIPT_ID_FIELDS = ["task_id", "id", "request_id", "requestId", "video_id", "job_id"] as const;
const SECURE_SKILL_RESERVED_LOCATION_SEGMENTS = new Set([
  "content", "generations", "health", "health_check", "jobs", "status", "tasks", "video", "videos",
]);

function receiptSha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function secureSkillProviderRequestKey(params: VideoGenerateParams): string {
  const supplied = String(params.idempotencyKey || "").trim();
  if (/^[A-Za-z0-9._:-]{8,240}$/u.test(supplied)) return supplied;
  if (supplied) return `video-${receiptSha256(supplied).slice(0, 48)}`;
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function secureSkillIdempotencyHeaders(
  providerRequestKey: string,
  includeLegacyHeader = false,
): Record<string, string> {
  return {
    "X-Idempotency-Key": providerRequestKey,
    ...(includeLegacyHeader ? { "Idempotency-Key": providerRequestKey } : {}),
  };
}

/** Secure Skill task IDs are opaque scalars, never URLs, query strings, or response objects. */
function secureSkillReceiptTaskId(value: unknown): string {
  const id = videoSubmissionTaskId(value);
  if (!id || id.length > 256 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(id)) return "";
  return SECURE_SKILL_RESERVED_LOCATION_SEGMENTS.has(id.toLowerCase()) ? "" : id;
}

function secureSkillReceiptRecords(data: Record<string, unknown>): Array<{ path: string; record: Record<string, unknown> }> {
  const records = [{ path: "", record: data }];
  const rootTask = data.task;
  if (rootTask && typeof rootTask === "object" && !Array.isArray(rootTask)) {
    records.push({ path: "task.", record: rootTask as Record<string, unknown> });
  }
  const nestedData = data.data;
  if (nestedData && typeof nestedData === "object" && !Array.isArray(nestedData)) {
    const record = nestedData as Record<string, unknown>;
    records.push({ path: "data.", record });
    const nestedTask = record.task;
    if (nestedTask && typeof nestedTask === "object" && !Array.isArray(nestedTask)) {
      records.push({ path: "data.task.", record: nestedTask as Record<string, unknown> });
    }
  }
  return records;
}

function secureSkillTaskIdFromBody(data: Record<string, unknown>): string {
  for (const { record } of secureSkillReceiptRecords(data)) {
    for (const field of SECURE_SKILL_RECEIPT_ID_FIELDS) {
      const id = secureSkillReceiptTaskId(record[field]);
      if (id) return id;
    }
  }
  return "";
}

function secureSkillTaskIdFromLocation(
  location: string | null,
  endpoint: string,
  collectionSegments: readonly string[] = ["videos"],
): string {
  const raw = location?.trim() || "";
  if (!raw || /[\u0000-\u001f\u007f]/u.test(raw)) return "";
  // A bare opaque ID is permitted. Values containing URL syntax must pass the
  // same-host, protocol-specific collection/{id} check; query values are never IDs.
  if (!/[/?#]/u.test(raw)) return secureSkillReceiptTaskId(raw);
  try {
    const endpointUrl = new URL(endpoint);
    const locationUrl = new URL(raw, endpointUrl);
    if (locationUrl.host !== endpointUrl.host || locationUrl.protocol !== endpointUrl.protocol) return "";
    const segments = locationUrl.pathname.split("/").filter(Boolean).map(segment => decodeURIComponent(segment));
    if (segments.length < 2) return "";
    const collection = segments[segments.length - 2].toLowerCase();
    const allowedCollections = new Set(collectionSegments.map(segment => segment.toLowerCase()));
    if (!allowedCollections.has(collection)) return "";
    return secureSkillReceiptTaskId(segments[segments.length - 1]);
  } catch {
    return "";
  }
}

function secureSkillSubmissionReceipt(
  endpoint: string,
  providerRequestKey: string,
  response?: { resp: Response; data: Record<string, unknown>; responseMetadata: VideoSubmissionResponseMetadata },
): VideoSubmissionReceiptEvidence {
  let endpointHost = "invalid";
  try { endpointHost = new URL(endpoint).host || "invalid"; } catch { /* Keep a non-sensitive sentinel. */ }
  if (!response) {
    return {
      schemaVersion: 1,
      receiptState: "transport_unavailable",
      endpointHost,
      providerRequestKeySha256: receiptSha256(providerRequestKey),
    };
  }
  const location = response.resp.headers.get("Location");
  const mime = (response.resp.headers.get("Content-Type") || "").split(";", 1)[0].trim().toLowerCase();
  const candidateFieldPaths = secureSkillReceiptRecords(response.data).flatMap(({ path, record }) =>
    SECURE_SKILL_RECEIPT_ID_FIELDS.filter(field => Object.prototype.hasOwnProperty.call(record, field)).map(field => `${path}${field}`),
  );
  // Keep only a fixed diagnostic label. Do not retain provider messages/codes,
  // or use this label to decide acceptance, retries, task state or settlement.
  const errorCodes = secureSkillReceiptRecords(response.data).flatMap(({ record }) => {
    const error = record.error && typeof record.error === "object" && !Array.isArray(record.error)
      ? record.error as Record<string, unknown> : {};
    return [record.code, record.type, error.code, error.type];
  }).filter((value): value is string => typeof value === "string" && value.length <= 80)
    .map(value => value.trim().toLowerCase());
  const diagnosticCategory: NonNullable<VideoSubmissionReceiptEvidence["diagnosticCategory"]> = response.resp.status === 429
    ? "provider_busy"
    : response.resp.status === 401 || errorCodes.some(code => ["invalid_api_key", "invalid_token", "authentication_error", "unauthorized"].includes(code))
      ? "credential_rejected"
      : [400, 422].includes(response.resp.status) || errorCodes.some(code => ["invalid_request_error", "invalid_request", "invalid_parameter", "invalid_argument", "validation_error"].includes(code))
        ? "parameter_rejected"
        : response.resp.status >= 500 && response.resp.status <= 599
          ? "provider_error"
          : "unclassified";
  return {
    schemaVersion: 1,
    receiptState: response.responseMetadata.parseState === "unreadable" ? "response_body_unreadable" : "response_received",
    endpointHost,
    providerRequestKeySha256: receiptSha256(providerRequestKey),
    httpStatus: response.resp.status,
    contentType: /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/u.test(mime) ? mime : undefined,
    responseBodyBytes: response.responseMetadata.bodyBytes,
    responseBodySha256: response.responseMetadata.bodySha256,
    responseParseState: response.responseMetadata.parseState,
    diagnosticCategory,
    locationPresent: Boolean(location),
    locationSha256: location ? receiptSha256(location) : undefined,
    candidateFieldPaths,
  };
}

function providerReportsMissingVideoTask(data: Record<string, unknown>) {
  const error = data.error && typeof data.error === "object" ? data.error as Record<string, unknown> : null;
  return ["task_not_exist", "task_not_found", "task_expired"].includes(safeStr(error?.code || data.code).toLowerCase());
}

/** 仅探测查询路由。凭据能查询特定原单、账户有余额及能生成均须另行核实。 */
export async function checkGaoruiHealth(apiEndpoint: string, apiKey: string): Promise<{ ok: boolean; ms: number; error?: string }> {
  const baseUrl = apiEndpoint.replace(/\/+$/, "").replace(/\/v1$/, "");
  const start = Date.now();
  try {
    // 无效任务只用于探测接口，认证失败和限流不能视为可用。
    const resp = await fetch(`${baseUrl}/v1/videos/health_check`, {
      method: "GET",
      redirect: "error",
      headers: { "Authorization": `Bearer ${apiKey}`, "Accept": "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
    const ms = Date.now() - start;
    if (resp.status === 401 || resp.status === 403) {
      return { ok: false, ms, error: `状态查询授权失败 HTTP ${resp.status}` };
    }
    if (resp.status === 429) return { ok: false, ms, error: "状态查询受到限流 HTTP 429" };
    if (resp.ok || resp.status === 400 || resp.status === 404) {
      const data = await safeParseJson(resp);
      if (providerReportsMissingVideoTask(data) || (resp.ok && !data.error && data.id === "health_check" && safeStr(data.status))) {
        return { ok: true, ms, error: "仅确认接口可达，尚未验证原任务查询权限" };
      }
    }
    return { ok: false, ms, error: `查询接口未返回可识别的任务回执 HTTP ${resp.status}` };
  } catch {
    const ms = Date.now() - start;
    return { ok: false, ms, error: ms >= 5000 ? "连接超时" : "网络不可达" };
  }
}

/** 高瑞比例→像素映射 */
const GAORUI_SIZE_MAP: Record<string, string> = {
  "16:9": "1280x720",
  "9:16": "720x1280",
  "1:1": "1024x1024",
  "4:3": "960x720",
  "3:4": "720x960",
  "3:2": "1792x1024",
  "2:3": "1024x1792",
};

const GAORUI_ALLOWED_PIXEL_SIZES = new Set([
  "720x1280",
  "1280x720",
  "1024x1024",
  "1792x1024",
  "1024x1792",
]);

function gaoruiPixelSize(resolution: unknown, aspectRatio: string): string {
  const requested = String(resolution || "").trim().toLowerCase();
  // The public UI passes tiers such as `720p` in both resolution fields. The
  // Gaorui Grok 1.0 API calls this field `size`, but accepts only exact pixel
  // dimensions (or an aspect ratio). Never forward a UI tier as `size`.
  if (GAORUI_ALLOWED_PIXEL_SIZES.has(requested)) return requested;
  if (Object.prototype.hasOwnProperty.call(GAORUI_SIZE_MAP, requested)) {
    return GAORUI_SIZE_MAP[requested];
  }
  return GAORUI_SIZE_MAP[aspectRatio] || "1280x720";
}

/**
 * 将目标时长映射到 Omni Flash 支持的档位
 * Omni Flash 官方支持：6秒、8秒、10秒
 *
 * 映射规则（向上取最近的档位）：
 *   ≤6秒 → 6（最小档）
 *   7-8秒 → 8
 *   9-10秒 → 10
 *   >10秒 → 10（最大档，超出部分会被截断）
 */
function mapToOmniFlashDuration(targetSeconds: number): number {
  if (targetSeconds <= 6) return 6;
  if (targetSeconds <= 8) return 8;
  return 10;
}

// Interpret only a provider's explicit job state. A timeout of the HTTP call
// itself has no such meaning and must never lead to a second paid submission.
function gaoruiTerminalFailure(taskId: string, data: Record<string, unknown>): VideoTaskResult | undefined {
  const status = safeStr(data.status).trim().toLowerCase();
  if (normalizeVideoStatus(status) !== "failed") return;
  const cancelled = status === "cancelled" || status === "canceled";
  const reason = data.error && typeof data.error === "object"
    ? safeStr((data.error as Record<string, unknown>).message) : safeStr(data.error);
  const fallback = cancelled ? "视频任务已取消" : status === "expired" ? "视频任务已过期并终止"
    : ["timeout", "timed_out"].includes(status) ? "上游生成超时，任务已结束" : "视频生成失败";
  return { taskId, status: "failed", progress: safeNum(data.progress, 0),
    ...(cancelled ? { terminalState: "cancelled" as const } : {}),
    error: sanitizeVideoProviderDiagnostic(reason || safeStr(data.message) || fallback) };
}

async function generateGaoruiVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const baseUrl = config.api_endpoint.replace(/\/+$/, "").replace(/\/v1$/, "");
  const submitUrl = `${baseUrl}/v1/videos`;

  // ① 构建请求参数
  const aspectRatio = params.aspectRatio || "16:9";
  const modelName = config.model_name || "grok-imagine-1.0-video";
  const createContract = gaoruiVideoCreateContractAdmission({ ...config, model_name: modelName });
  if (!createContract.ready) throw new Error(`${createContract.code}: ${createContract.message}`);
  const muse = isGaoruiMuse(config);
  if (muse || isGaoruiH3NativeModel(modelName) || isGaoruiGrokNativeModel(modelName) || modelName === "omni_flash-1.2") {
    const h3 = isGaoruiH3NativeModel(modelName);
    const body = muse ? gaoruiMuseBody(config, params, true)
      : modelName === "omni_flash-1.2" ? gaoruiOmniBody(config, params)
      : h3 ? gaoruiH3NativeBody(config, params) : gaoruiGrokNativeBody({ ...config, model_name: modelName }, params);
    const acknowledgement = await videoSubmitOnce(submitUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.api_key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(h3 ? 150_000 : 15_000),
    });
    if (!acknowledgement) return videoSubmissionUnknown();
    const { resp, data } = acknowledgement;
    const locationId = resp.headers.get("Location")?.match(/\/videos\/([^/?#]+)/)?.[1];
    const taskId = videoSubmissionTaskId(data.task_id, data.id, locationId);
    if (!taskId) return videoSubmissionWithoutTask(resp, data, muse ? "高瑞 Muse 提交" : h3 ? "高瑞 H3 提交" : modelName === "omni_flash-1.2" ? "高瑞 Omni 提交" : "高瑞 Grok 提交");
    const terminal = resp.ok && gaoruiTerminalFailure(taskId, data);
    if (terminal) return terminal;
    const status = safeStr(data.status, "processing").toLowerCase(), progress = safeNum(data.progress, 0);
    return { taskId, status: ["queued", "pending", "submitted"].includes(status) && !progress ? "queued" : "processing", progress };
  }
  if (isGaoruiSeedanceNativeModel(modelName)) {
    const body = gaoruiSeedanceNativeBody(config, params);
    const acknowledgementTimeout = params.commerceReferenceSubmission && params.sourceVideoUrl ? 150_000 : 15_000;
    const acknowledgement = await videoSubmitOnce(submitUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.api_key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(acknowledgementTimeout),
    });
    if (!acknowledgement) return videoSubmissionUnknown();
    const { resp, data } = acknowledgement;
    const locationId = resp.headers.get("Location")?.match(/\/videos\/([^/?#]+)/)?.[1];
    const taskId = videoSubmissionTaskId(data.task_id, data.id, locationId);
    if (!taskId) return videoSubmissionWithoutTask(resp, data, "高瑞 Seedance 提交");
    const terminal = resp.ok && gaoruiTerminalFailure(taskId, data);
    if (terminal) return terminal;
    const status = safeStr(data.status, "processing").toLowerCase();
    const progress = safeNum(data.progress, 0);
    return { taskId, status: ["queued", "pending", "submitted"].includes(status) && !progress ? "queued" : "processing", progress };
  }
  const isV15 = modelName.includes("1.5");
  const isV15Preview = isV15 && modelName.includes("preview");
  const isOmni = modelName.startsWith("omni_");
  const isOmniEdit = modelName.includes("abra_edit");
  const isGaoruiVeo = /^veo_3_1(?:-fl|-components)?$/.test(modelName);
  const isSeedance2 = /^seedance-2\.0(?:-|$)/i.test(modelName);

  // 提示词时长解析只作兼容兜底；正常链路始终显式传入模型提交时长。
  // 优先级：显式传入的duration > 提示词解析时长 > 模型默认时长
  const parsedDuration = extractPromptDurationSeconds(params.prompt);
  const isOmniFlash = isOmni && modelName.includes("flash");
  const finalDuration = params.duration || parsedDuration || config.duration_seconds || 10;
  // 映射到Omni Flash支持的档位（6/8/10秒），其他模型用原始值
  const mappedDuration = isOmniFlash ? mapToOmniFlashDuration(finalDuration) : finalDuration;

  if (parsedDuration && parsedDuration !== mappedDuration) {
    console.log(`${GR_LOG} 提示词解析时长=${parsedDuration}秒 → 映射到模型档位=${mappedDuration}秒`);
  }

  const configuredQuality = (config.api_protocol_config as Record<string, unknown>)?.quality;
  const body: Record<string, unknown> = {
    model: modelName,
    prompt: params.prompt,
    aspect_ratio: aspectRatio,
    seconds: mappedDuration,
    quality: typeof configuredQuality === "string" && configuredQuality.trim()
      ? configuredQuality.trim()
      : isOmni ? "high" : "standard",
  };
  if (isSeedance2) delete body.quality;
  if (isGaoruiVeo) { delete body.quality; delete body.seconds; }
  if (params.negativePrompt) body.negative_prompt = params.negativePrompt;

  // Omni系列使用resolution参数（720p/1080p/4k），Grok系列使用size参数（像素尺寸）
  // api_protocol_config.resolution 可作为模型级默认分辨率
  const configResolution = (config.api_protocol_config as Record<string, unknown>)?.resolution as string | undefined;
  if (isOmni) {
    body.resolution = params.resolutionTier || configResolution || "1080p";
  } else if (isSeedance2 || isGaoruiVeo) {
    body.resolution = params.resolutionTier || configResolution || "720p";
  } else if (isV15) {
    const requestedTier = String(params.resolutionTier || configResolution || "720p").toLowerCase();
    body.resolution = requestedTier === "480p" ? "480p" : "720p";
  } else {
    body.size = gaoruiPixelSize(params.resolution, aspectRatio);
  }

  // Omni Edit模型需要source_video_url（视频编辑）
  if (isOmniEdit && params.sourceVideoUrl) {
    body.source_video_url = params.sourceVideoUrl;
  }

  // 当只有referenceImageUrl没有imageUrl时，将referenceImageUrl提升为imageUrl
  // 仅对支持图片输入的模型生效：参考图作为视频生成的输入图
  // （上游API的 image_url/image_urls 是实际图片输入入口，reference_image_url 字段常被忽略）
  // Omni等纯文生视频模型(supports_image_input=false)不提升，避免发送不接受的数据导致API报错
  if (!params.imageUrl && params.referenceImageUrl && config.supports_image_input) {
    const refUrl = params.referenceImageUrl;
    params = { ...params, imageUrl: refUrl };
    console.log(`${GR_LOG} 参考图已提升为输入图`);
  }

  // 图片参数处理
  // Omni系列使用 input_reference（URL数组，支持参考图/首帧/尾帧）
  // Grok 1.0 / 1.5 都使用 image_urls；1.5 正式版最多 5 图，preview 保持单图能力。
  if (isSeedance2) {
    const protocolConfig = (config.api_protocol_config || {}) as Record<string, unknown>;
    const imageField = typeof protocolConfig.image_field === "string" ? protocolConfig.image_field : "reference_images";
    const sourceVideoField = typeof protocolConfig.source_video_field === "string" ? protocolConfig.source_video_field : "reference_videos";
    const audioField = typeof protocolConfig.audio_field === "string" ? protocolConfig.audio_field : "reference_audios";
    const referenceImages = [params.imageUrl, params.referenceImageUrl, params.lastFrameUrl, ...(params.imageUrls || [])]
      .filter((url, index, urls): url is string => typeof url === "string" && /^https:\/\//i.test(url) && urls.indexOf(url) === index);
    const sourceVideoUrl = params.sourceVideoUrl;
    const referenceAudios = [params.audioUrl, ...(params.audioUrls || [])]
      .filter((url, index, urls): url is string => typeof url === "string" && /^https:\/\//i.test(url) && urls.indexOf(url) === index);
    if (referenceImages.length > 0) body[imageField] = referenceImages;
    if (sourceVideoUrl && /^https:\/\//i.test(sourceVideoUrl)) body[sourceVideoField] = [sourceVideoUrl];
    if (referenceAudios.length > 0) body[audioField] = referenceAudios;
    body.generate_audio = params.generateAudio ?? protocolConfig.generate_audio !== false;
  } else if (isOmni) {
    const refs: string[] = [];
    if (params.imageUrl) refs.push(params.imageUrl);
    if (params.lastFrameUrl) refs.push(params.lastFrameUrl);
    for (const ref of params.imageUrls || []) if (!refs.includes(ref)) refs.push(ref);
    if (refs.length > 0) {
      body.input_reference = refs;
    }
    // 首尾帧模式：同时有首帧和尾帧时启用 first_last_frame
    if (params.imageUrl && params.lastFrameUrl) {
      body.first_last_frame = true;
    }
  } else if (isGaoruiVeo) {
    if (modelName !== "veo_3_1") {
      const refs = [params.imageUrl, params.lastFrameUrl, params.referenceImageUrl, ...(params.imageUrls || [])]
        .filter((value, index, items): value is string => Boolean(value) && items.indexOf(value) === index);
      if (!refs.length) return { taskId: "", status: "failed", error: "Veo 首尾帧或参考图模型必须提供图片" };
      const componentLimit = getGaoruiVeoComponentsReferenceLimit(config);
      if (componentLimit !== null && refs.length > componentLimit) {
        return { taskId: "", status: "failed", error: `Veo 多图参考模型最多支持 ${componentLimit} 张参考图片，本次未提交上游` };
      }
      body.images = modelName.endsWith("-fl") ? refs.slice(0, 2) : refs;
    }
  } else {
    const protocolConfig = (config.api_protocol_config || {}) as Record<string, unknown>;
    const configuredMaximum = Number(protocolConfig.max_reference_images);
    const maximumImages = Number.isFinite(configuredMaximum) && configuredMaximum > 0
      ? Math.min(9, Math.round(configuredMaximum))
      : isV15Preview ? 1 : isV15 ? 5 : 9;
    const refs = [params.imageUrl, params.referenceImageUrl, params.lastFrameUrl, ...(params.imageUrls || [])]
      .filter((value, index, items): value is string => typeof value === "string" && value.trim().length > 0 && items.indexOf(value) === index)
      .slice(0, maximumImages);
    if (refs.length > 0) body.image_urls = refs;
  }

  // Preview 保持必须参考图；正式 1.5 支持文生、单图和最多五图。
  if (isV15Preview && !Array.isArray(body.image_urls)) {
    return {
      taskId: "",
      status: "failed",
      error: "Grok Imagine 1.5 必须提供参考图片",
    };
  }

  // Omni Edit模型必须有源视频
  if (isOmniEdit && !params.sourceVideoUrl) {
    return {
      taskId: "",
      status: "failed",
      error: "视频编辑模型必须提供源视频",
    };
  }

  const headers = {
    "Authorization": `Bearer ${config.api_key}`,
    "Content-Type": "application/json",
    "Accept": "application/json",
  };

  console.log(`${GR_LOG} 提交视频: model=${modelName}, resolution=${body.resolution || body.size}, seconds=${body.seconds}, 图生=${!!params.imageUrl}, 视频参考=${!!params.sourceVideoUrl}, 音频参考=${!!params.audioUrl}, 视频编辑=${isOmniEdit}`);

  // 丢失提交回执不能证明失败：保留原任务，任何情况下都不自动重发 POST。
  const acknowledgement = await videoSubmitOnce(submitUrl, {
    method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  if (!acknowledgement) return videoSubmissionUnknown();
  const { resp, data } = acknowledgement;
  const locationId = resp.headers.get("Location")?.match(/\/videos\/([^/?#]+)/)?.[1];
  const taskId = videoSubmissionTaskId(data.id, data.task_id, locationId);
  if (!taskId) return videoSubmissionWithoutTask(resp, data, "高瑞提交");
  const terminal = resp.ok && gaoruiTerminalFailure(taskId, data);
  if (terminal) return terminal;

  const status = safeStr(data.status, "processing").toLowerCase();
  const rawProgress = extractVideoTaskProgress(data);
  const isQueued = (status === "queued" || status === "pending" || status === "submitted") && !rawProgress;
  return { taskId, status: isQueued ? "queued" : "processing", progress: rawProgress };
}

async function pollGaoruiVideo(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const baseUrl = config.api_endpoint.replace(/\/+$/, "").replace(/\/v1$/, "");
  const pollUrl = `${baseUrl}/v1/videos/${encodeURIComponent(taskId)}`;

  const resp = await fetch(pollUrl, {
    method: "GET",
    redirect: "error",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Accept": "application/json",
    },
    signal: AbortSignal.timeout(30_000),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    let providerMessage = "";
    let missingTask = false;
    try {
      const errJson = JSON.parse(errText) as Record<string, unknown>;
      missingTask = providerReportsMissingVideoTask(errJson);
      const nestedError = errJson?.error;
      providerMessage = (nestedError && typeof nestedError === "object" && !Array.isArray(nestedError)
        ? safeStr((nestedError as Record<string, unknown>).message) : "")
        || safeStr(errJson?.message)
        || safeStr(nestedError);
    } catch { /* ignore */ }
    // 保留 HTTP 状态供认证分类使用，且不向日志/异常泄漏上游凭据或签名参数。
    const errMsg = sanitizeVideoProviderDiagnostic(`高瑞状态查询 HTTP ${resp.status}${providerMessage ? `: ${providerMessage}` : ""}`);
    // 5xx 不判死，可能是临时故障，让前端继续轮询
    if (resp.status >= 500) {
      console.warn(`${GR_LOG} 轮询5xx(${resp.status})，保持processing: ${errMsg}`);
      return unavailableVideoQuery(taskId, resp.status);
    }
    if ((resp.status === 400 || resp.status === 404) && (missingTask || /task[_ ](?:not[_ ](?:exist|found)|expired)|任务不存在|任务已过期/iu.test(providerMessage))) {
      return { taskId, status: "failed", error: "任务不存在或已过期" };
    }
    // A reverse proxy's generic 404 says nothing about the paid job.
    if (resp.status === 404) return unavailableVideoQuery(taskId, 404);
    throw Object.assign(new Error(errMsg), { videoProviderQueryHttpStatus: resp.status });
  }

  const data = await safeParseJson(resp);
  if (!safeStr(data.status).trim()) return providerReportsMissingVideoTask(data)
    ? { taskId, status: "failed", error: "任务不存在或已过期" } : unavailableVideoQuery(taskId, 0);
  const terminal = gaoruiTerminalFailure(taskId, data);
  if (terminal) return terminal;
  const status = safeStr(data.status, "processing").trim().toLowerCase();

  // Gaorui may return a provider alias. Always retain the original authenticated query ID.
  const isNativeSeedance = isGaoruiSeedanceNativePollModel(config.model_name);
  // ✅ 上游成功 → 我们成功
  if (status === "completed" || status === "succeeded" || status === "success") {
    // 提取视频URL（六级降级）：
    //   ① 顶层 video_url
    //   ② 顶层 url（gaorui实际返回格式：{url: "https://media.veo9.uk/.../0.mp4"}）
    //   ③ content.video_url
    //   ④ metadata.video_url / metadata.url
    //   ⑤ output.url（嵌套格式）
    //   ⑥ /v1/videos/{id}/content 下载接口（需认证，浏览器无法直接播放，最后降级）
    let videoUrl = safeStr(data.video_url);
    if (!videoUrl) {
      videoUrl = safeStr(data.url);
    }
    if (!videoUrl) {
      const content = data.content;
      if (content && typeof content === "object" && !Array.isArray(content)) {
        videoUrl = safeStr((content as Record<string, unknown>).video_url);
      }
    }
    if (!videoUrl) {
      const metadata = data.metadata;
      if (metadata && typeof metadata === "object" && !Array.isArray(metadata)) {
        videoUrl = safeStr((metadata as Record<string, unknown>).video_url)
          || safeStr((metadata as Record<string, unknown>).url);
      }
    }
    if (!videoUrl) {
      const output = data.output;
      if (output && typeof output === "object" && !Array.isArray(output)) {
        videoUrl = safeStr((output as Record<string, unknown>).url);
      }
    }

    // 最终降级：走 /v1/videos/{task_id}/content 下载接口
    if (!videoUrl) {
      videoUrl = `${baseUrl}/v1/videos/${encodeURIComponent(taskId)}/content`;
      console.log(`${GR_LOG} video_url为空，降级使用content接口: ${videoUrl}`);
    }

    // 标记是否需要代理播放：/content 端点需要 API key 认证，浏览器无法直接播放
    const needsProxy = videoUrl.includes("/v1/videos/") && videoUrl.endsWith("/content");

    console.log(`${GR_LOG} 任务完成: taskId=${taskId}, hasVideoUrl=${Boolean(videoUrl)}, needsProxy=${needsProxy}`);
    return {
      taskId,
      status: "success",
      videoUrl,
      needsProxy,
      progress: safeNum(data.progress, 100),
      ...(isNativeSeedance ? { usage: parseVideoTokenUsage(data) } : {}),
    };
  }

  // ⏳ 上游在跑 → 我们继续等（严格同步，不超时判死）
  // 注意：高瑞API在渲染阶段仍返回 status="queued"，需用 progress 判断实际阶段
  // progress > 0 说明已分配资源正在渲染，应映射为 processing
  const progressVal = safeNum(data.progress, null);
  const isQueued = (status === "queued" || status === "pending" || status === "submitted") && !progressVal;
  console.log(`${GR_LOG} 轮询中: taskId=${taskId}, status=${status}, progress=${progressVal}`);
  return {
    taskId,
    status: isQueued ? "queued" : "processing",
    progress: progressVal,
  };
}

// ─── 云雾视频专属通道（隔离于通用 openapi_video） ──────────────────
/**
 * 云雾视频专属通道（yunwu_video）
 * 独立于通用 openapi_video，确保云雾平台变更不影响其他平台
 *
 * 提交：POST {base}/v1/video/create  {model, prompt, aspect_ratio, size, duration, images}
 * 轮询：GET  {base}/v1/video/query?id={task_id}
 *
 * 响应格式（双格式兼容）：
 *   格式A（嵌套）：{data: {task_id: "task_xxx", status: "processing"}, code: 200}
 *   格式B（根级）：{id: "grok:xxx", status: "processing", status_update_time}
 *
 * 提交返回状态：pending, processing, submitted
 * 轮询返回状态：pending → image_downloading → video_generating → video_generation_completed →
 *   video_upsampling → video_upsampling_completed → completed
 * 失败态：failed, error, terminated, cancelled, video_generation_failed, video_upsampling_failed
 *
 * 设计原则：
 * 1. 连接预检——5秒快速检测上游可达性，不可达立即反馈，不浪费用户180秒等待
 * 2. 超时优化——提交30秒/轮询15秒，符合视频API实际响应节奏
 * 3. 上游终止→平台终止——检测terminated/cancelled状态，立即反馈用户
 * 4. 错误码识别——code=task_failed/error 时提取中文错误信息
 * 5. 隔离性——云雾专属代码，不与其他平台交叉
 *
 * 支持模型：grok-video-3, grok-video-3-10s, veo3.1-fast 等
 * 支持比例：16:9, 9:16, 1:1, 3:2, 2:3
 */

// ──── New API (openclaw) 专属适配器 ────────────────────────────────────
// 协议文档：demo_veo.py
// 特点：
// 1. 请求格式——image(单张)/images(多张)/input_reference(参考图)，不是image_url
// 2. task_id三级提取——id → task_id → data.id
// 3. 状态词丰富——completed/succeeded/success/failed/error/failure/cancelled/canceled
// 4. 专用字段——retry_times(1-5), metadata(aspect_ratio/orientation/enhance_prompt等)
// 5. 错误格式——{code,message,data} 和 {status:"failed",error:{code,message}}
// 6. 隔离性——New API专属代码，不与其他平台交叉

/** New API (openclaw) 连接预检 */
async function checkNewApiHealth(baseUrl: string, apiKey: string): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const url = baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1/models';
  const start = Date.now();
  try {
    const resp = await fetch(url, {
      method: 'GET', redirect: 'error',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Accept': 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
    const directory = resp.ok ? await resp.json().catch(() => null) : null;
    const ok = resp.ok && Array.isArray(directory?.data);
    return { ok, latencyMs: Date.now() - start, ...(!ok ? { error: "无法读取上游模型目录（HTTP " + resp.status + "）" } : {}) };
  } catch (e: unknown) {
    return { ok: false, latencyMs: Date.now() - start, error: (e as Error).message };
  }
}

/** New API (openclaw) 提交视频任务 */
async function generateNewApiVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const baseUrl = config.api_endpoint.replace(/\/+$/, '').replace(/\/v1\/?$/, '');
  const apiKey = config.api_key || '';
  const jimeng = jimengTier(config.api_endpoint, config.model_name);
  const submitUrl = baseUrl + (jimeng ? JIMENG_TASKS : '/v1/videos');
  const proto = config.api_protocol_config || {};
  const requestFormat = proto.request_format || "json";
  const durationSec = params.duration || config.duration_seconds;
  const idempotencyKey = String(params.idempotencyKey || "").trim();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    Accept: "application/json",
  };
  if (/^[A-Za-z0-9._:-]{8,240}$/u.test(idempotencyKey)) headers["Idempotency-Key"] = idempotencyKey;

  let requestBody: BodyInit;
  if (jimeng) {
    headers["Content-Type"] = "application/json";
    requestBody = JSON.stringify(jimengVideoBody(config, params));
  } else if (requestFormat === "multipart") {
    const form = new FormData();
    form.set("model", String(config.model_name || ""));
    form.set("prompt", params.prompt);
    const sizeField = String(proto.size_field || "size").trim();
    const sizeSource = proto.size_value_source || "pixel_size";
    const aspectRatio = params.aspectRatio || "16:9";
    const pixelSizeByRatio: Record<string, string> = {
      "16:9": "1280x720",
      "9:16": "720x1280",
      "1:1": "720x720",
      "4:3": "960x720",
      "3:4": "720x960",
    };
    const sizeValue = sizeSource === "aspect_ratio"
      ? aspectRatio
      : sizeSource === "resolution"
        ? String(params.resolutionTier || proto.default_resolution || params.resolution || "720p")
        : String(params.resolution || pixelSizeByRatio[aspectRatio] || "1280x720");
    if (sizeField) form.set(sizeField, sizeValue);
    const durationField = String(proto.duration_field || "seconds").trim();
    if (durationField && durationSec) form.set(durationField, String(durationSec));

    const referenceUrl = params.imageUrl || params.referenceImageUrl || "";
    if (referenceUrl && config.supports_image_input) {
      try {
        const material = await readSuanlichengMaterial(referenceUrl, "image", params.inputOwnerId);
        const contentType = material.contentType || "image/png";
        const extension = contentType === "image/jpeg" ? "jpg" : contentType === "image/webp" ? "webp" : "png";
        form.set(String(proto.image_field || "input_reference"), new Blob([material.buffer], { type: contentType }), `reference.${extension}`);
      } catch (error) {
        return { taskId: "", status: "failed", error: error instanceof Error ? error.message : "参考图片读取失败，请重新上传" };
      }
    }
    requestBody = form;
  } else {
    headers["Content-Type"] = "application/json";

    // LConAI 的字段白名单会随模型别名变化。既有 NewAPI 模型默认继续发送 ratio；
    // 已实测拒绝宽高比字段的模型必须通过配置显式省略，不能在失败后用第二次付费 POST 猜字段。
    const body: Record<string, unknown> = {
      model: config.model_name,
      prompt: params.prompt,
    };
    if (proto.omit_aspect_ratio !== true) {
      const aspectRatioField = String(proto.aspect_ratio_field || "ratio").trim();
      if (aspectRatioField) body[aspectRatioField] = params.aspectRatio || "16:9";
    }

    const durationField = String(proto.duration_field || "duration").trim();
    if (durationField && durationSec) body[durationField] = durationSec;
    const resolutionValue = String(params.resolutionTier || proto.default_resolution || params.resolution || "").trim();
    if (resolutionValue) body[String(proto.resolution_field || "resolution")] = resolutionValue;

    // 图片：URL 字符串数组（LConAI Seedance JSON 契约）；按首帧、尾帧、参考图顺序提交。
    const imageUrls: string[] = [];
    if (params.imageUrl) imageUrls.push(params.imageUrl);
    if (params.lastFrameUrl) imageUrls.push(params.lastFrameUrl);
    if (params.referenceImageUrl && !imageUrls.includes(params.referenceImageUrl)) imageUrls.push(params.referenceImageUrl);
    if (Array.isArray(params.imageUrls)) {
      for (const extra of params.imageUrls) {
        if (typeof extra === "string" && extra && !imageUrls.includes(extra)) imageUrls.push(extra);
      }
    }
    if (imageUrls.length > 0) body[String(proto.image_field || "images")] = imageUrls;
    const audioUrls=[params.audioUrl,...(params.audioUrls||[])].filter((value,index,values):value is string=>typeof value==='string'&&!!value&&!values.slice(0,index).includes(value));
    if(audioUrls.length>0)body[String(proto.audio_field || "audios")]=audioUrls;
    if(params.sourceVideoUrl)body[String(proto.source_video_field || "videos")]=[params.sourceVideoUrl];
    const generateAudio = params.generateAudio ?? proto.generate_audio;
    if(generateAudio!==undefined)body.generate_audio=generateAudio;
    requestBody = JSON.stringify(body);
  }

  // One provider POST only: a lost acknowledgement is not a confirmed failure.
  try {
    const response = await fetch(submitUrl, {
      method: "POST", headers, redirect: "error",
      body: requestBody, signal: AbortSignal.timeout(30_000),
    });
    let data: Record<string, unknown>;
    try { data = await response.json(); } catch {
      return response.ok || response.status >= 500
        ? videoSubmissionUnknown()
        : { taskId: "", status: "failed", error: `上游拒绝提交（HTTP ${response.status}）` };
    }
    // A schema rejection is returned to the caller. It is never "repaired" by
    // issuing a second paid POST because that would break exactly-once safety.
    if (response.status >= 500) { await response.body?.cancel().catch(() => undefined); return videoSubmissionUnknown(); }
    if (!response.ok) {
      const detail = data.error && typeof data.error === "object" ? data.error as Record<string, unknown> : {};
      return { taskId: "", status: "failed", error: String(data.message || detail.message || `上游拒绝提交（HTTP ${response.status}）`) };
    }
    const nested = data.data && typeof data.data === "object" ? data.data as Record<string, unknown> : {};
    const taskId = videoSubmissionTaskId(data.id, data.task_id, nested.id, nested.task_id);
    return taskId ? { taskId, status: "queued", progress: null } : videoSubmissionUnknown();
  } catch { return videoSubmissionUnknown(); }
}

/** New API (openclaw) 轮询视频任务 */
async function pollNewApiVideo(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const baseUrl = config.api_endpoint.replace(/\/+$/, '').replace(/\/v1\/?$/, '');
  const apiKey = config.api_key || '';
  const jimeng = jimengTier(config.api_endpoint, config.model_name);
  const pollUrl = baseUrl + (jimeng ? JIMENG_TASKS : "/v1/videos") + "/" + encodeURIComponent(taskId);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);

  try {
    const resp = await fetch(pollUrl, {
      method: 'GET', redirect: 'error',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Accept': 'application/json' },
      signal: controller.signal,
    });

    if (!resp.ok && resp.status !== 404) return unavailableVideoQuery(taskId, resp.status);

    const data = await safeParseJson(resp);
    // A generic 404 may come from the reverse proxy. Only use a provider
    // task-specific response to close an already acknowledged request.
    if (resp.status === 404) {
      if (!providerReportsMissingVideoTask(data)) return unavailableVideoQuery(taskId, 404);
      return { taskId, status: 'failed', progress: 0, videoUrl: '', error: '任务不存在或已过期' };
    }

    // 提取上游状态
    const rawStatus = safeStr((data as Record<string, unknown>).status).toLowerCase();
    if (!rawStatus.trim()) return unavailableVideoQuery(taskId, 0);

    // 错误信息提取（New API 双格式：顶层 error 对象 或 code/message）
    const errorObj = (data as Record<string, unknown>).error;
    let errorMessage = '';
    if (errorObj && typeof errorObj === 'object') {
      errorMessage = safeStr((errorObj as Record<string, unknown>).message)
        || safeStr((errorObj as Record<string, unknown>).code);
    } else {
      errorMessage = safeStr((data as Record<string, unknown>).message)
        || safeStr((data as Record<string, unknown>).code);
    }

    const receiptId = videoSubmissionTaskId(data.id, data.task_id);
    // LConAI Seedance can expose the engine's cgt ID after accepting a task_ ID.
    // Never copy the mismatched response URL. Verify media for our original
    // receipt via the authenticated, same-origin content resource instead.
    if (resp.ok && baseUrl === "https://n.lconai.com"
      && /^seedance[-.]/i.test(String(config.model_name))
      && /^task_[a-z0-9]{32}$/i.test(taskId)
      && /^cgt-\d{14}-[a-z0-9]{5}$/i.test(String(receiptId))
      && (!data.task_id || data.task_id === taskId)
      && rawStatus === "completed" && data.object === "video"
      && (data.metadata as { volc?: { provider_status?: string } } | undefined)?.volc?.provider_status === "completed") {
      const contentUrl = pollUrl + "/content";
      const proof = await fetch(contentUrl, {
        method: "GET", redirect: "error", signal: controller.signal,
        headers: { Authorization: "Bearer " + apiKey, Range: "bytes=0-31", Accept: "video/mp4" },
      });
      const total = Number(/^bytes 0-31\/(\d+)$/i.exec(proof.headers.get("content-range") || "")?.[1]);
      if (proof.status === 206 && total > 32 && total <= 512 * 1024 * 1024
        && proof.headers.get("content-length") === "32"
        && proof.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "video/mp4") {
        const prefix = new Uint8Array(await proof.arrayBuffer());
        if (prefix.length === 32 && String.fromCharCode(...prefix.subarray(4, 8)) === "ftyp") {
          return { taskId, status: "success", progress: 100, videoUrl: contentUrl, needsProxy: true };
        }
      } else await proof.body?.cancel().catch(() => undefined);
    }
    if (!resp.ok || (receiptId && receiptId !== taskId)) {
      return { taskId, status: "processing", progress: null,
        error: !resp.ok ? "视频状态查询暂时异常" : "VIDEO_TASK_RECEIPT_ID_MISMATCH" };
    }
    const progress = extractVideoTaskProgress(data);

    // Native Seedance returns content.video_url. Older relays return a top-level URL.
    let videoUrl = (jimeng && data.content && typeof data.content === "object"
      ? safeStr((data.content as Record<string, unknown>).video_url) : "") || safeStr(data.video_url);
    if (!videoUrl) {
      videoUrl = safeStr((data as Record<string, unknown>).url);
    }
    if (!videoUrl) {
      const metadata = (data as Record<string, unknown>).metadata;
      if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
        videoUrl = safeStr((metadata as Record<string, unknown>).video_url) || safeStr((metadata as Record<string, unknown>).url);
      }
    }
    if (!videoUrl) {
      const output = (data as Record<string, unknown>).output;
      if (output && typeof output === 'object' && !Array.isArray(output)) {
        videoUrl = safeStr((output as Record<string, unknown>).video_url) || safeStr((output as Record<string, unknown>).url);
      }
    }

    // URL fragments are browser-only metadata and are never sent to the media
    // host. Some NewAPI relays append one to an otherwise valid signed result;
    // canonicalize it before the shared result-URL policy validates and stores
    // the address. Do not relax protocol/credential/port/hostname checks here.
    if (videoUrl) {
      try {
        const canonical = new URL(videoUrl);
        canonical.hash = '';
        videoUrl = canonical.toString();
      } catch {
        // The terminal result policy remains the authority for malformed URLs.
      }
    }

    // 状态映射——严格与上游同步
    if (['completed', 'succeeded', 'success'].includes(rawStatus)) {
      if (!videoUrl) return { taskId, status: "processing", progress: null };
      // 标记是否需要代理播放：/content 端点需要 API key 认证，浏览器无法直接播放
      const needsProxy = !!videoUrl && videoUrl.includes("/v1/videos/") && videoUrl.endsWith("/content");
      return {
        taskId,
        status: 'success',
        progress: progress ?? 100,
        videoUrl: videoUrl || '',
        needsProxy,
      };
    }

    if (['failed', 'error', 'failure', 'cancelled', 'canceled', 'terminated', 'expired'].includes(rawStatus)) {
      return {
        taskId,
        status: 'failed',
        progress: progress ?? 0,
        videoUrl: '',
        error: sanitizeVideoProviderDiagnostic(errorMessage || `视频生成失败(${rawStatus})`),
      };
    }

    // A queued status is separate from an upstream render percentage.
    return {
      taskId,
      status: ['queued', 'pending', 'submitted'].includes(rawStatus) ? 'queued' : 'processing',
      progress,
      videoUrl: '',
    };

  } catch {
    return unavailableVideoQuery(taskId, 0);
  } finally {
    clearTimeout(timeout);
  }
}

/** 云雾平台连接预检（5秒快速检测上游可达性） */
async function checkYunwuHealth(apiEndpoint: string, apiKey: string): Promise<{ ok: boolean; ms: number; error?: string }> {
  const baseUrl = apiEndpoint.replace(/\/v1(?:\/.*)?$/, "");
  const start = Date.now();
  try {
    const resp = await fetch(`${baseUrl}/v1/video/query?id=health_check`, {
      method: "GET",
      headers: { "Authorization": `Bearer ${apiKey}`, "Accept": "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
    const ms = Date.now() - start;
    // 任何非5xx响应都算平台在线（4xx说明平台活着，只是参数问题）
    return { ok: resp.status < 500, ms };
  } catch {
    const ms = Date.now() - start;
    return { ok: false, ms, error: ms >= 4500 ? "连接超时" : "网络不可达" };
  }
}

// ═══════════════════════════════════════════════════════════════
// 云雾视频专属通道 — 加强保护版
// 原则：① 状态只跟上游 ② 数据防御性校验 ③ 异常不扩散 ④ 关键节点可追踪
// ═══════════════════════════════════════════════════════════════

/** 云雾通道专用日志前缀，便于grep定位 */
const YW_LOG = "[云雾通道]";

/** 重试退避间隔（毫秒），指数递增：2s → 4s → 8s（由 backoffMs 函数实现） */

/**
 * 将上游各种状态值归一化为系统标准状态
 * 覆盖主流平台（openclaw/gaorui/yunwu/siliconflow/zhipu 等）的所有已知状态值
 */
function normalizeVideoStatus(raw: string): "success" | "failed" | "queued" | "processing" {
  const s = raw.toLowerCase().trim();
  // 成功
  if (["completed", "success", "succeeded", "done", "finished"].includes(s)) return "success";
  // 失败
  if (["failed", "failure", "error", "failed_error", "rejected", "terminated", "cancelled", "canceled", "expired", "timeout", "timed_out", "video_generation_failed", "video_upsampling_failed"].includes(s)) return "failed";
  // 排队中
  if (["queued", "pending", "waiting", "submitted", "created", "not_started"].includes(s)) return "queued";
  // 渲染中（默认）
  return "processing";
}

/** 安全提取字符串，null/undefined/object 一律降级为 fallback */
function safeStr(val: unknown, fallback = ""): string {
  if (val == null) return fallback;
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  return fallback; // object/array 等非标量一律降级
}

/** 安全提取数字，null/undefined/NaN 一律降级为 fallback */
function safeNum(val: unknown, fallback: number | null): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

/** 安全解析 JSON 响应体，解析失败返回空对象而非抛异常 */
async function safeParseJson(resp: Response): Promise<Record<string, unknown>> {
  try {
    const text = await resp.text();
    if (!text || text.trim().length === 0) return {};
    const parsed = JSON.parse(text);
    return (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed))
      ? parsed as Record<string, unknown>
      : { _raw: parsed };
  } catch {
    return {};
  }
}

/** 从云雾API响应中提取字段（兼容双格式：嵌套data.xxx 和 根级xxx），带类型防御 */
function yunwuExtract(data: Record<string, unknown>, rootKey: string, nestedKey?: string): unknown {
  try {
    // 优先尝试嵌套格式 data.xxx（云雾API实际返回格式）
    if (nestedKey) {
      const nested = data.data;
      if (nested != null && typeof nested === "object" && !Array.isArray(nested)) {
        const val = (nested as Record<string, unknown>)[nestedKey];
        if (val != null) return val;
      }
    }
    // 回退到根级格式 xxx
    const rootVal = data[rootKey];
    if (rootVal != null) return rootVal;
    if (nestedKey) {
      const nestedVal = data[nestedKey];
      if (nestedVal != null) return nestedVal;
    }
  } catch {
    // 提取异常不外泄，返回undefined
  }
  return undefined;
}

async function generateYunwuVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const baseUrl = config.api_endpoint.replace(/\/v1(?:\/.*)?$/, "");
  const submitUrl = `${baseUrl}/v1/video/create`;

  // ① 构建请求参数（防御性：每个字段都有兜底）
  const aspectRatio = params.aspectRatio || "16:9";
  const sizeFromResolution = params.resolution || "";
  const sizeFallback: Record<string, string> = {
    "16:9": "1280x720", "9:16": "720x1280", "1:1": "720x720",
    "4:3": "960x720", "3:4": "720x960",
    "3:2": "1080x720", "2:3": "720x1080",
  };
  const size = sizeFromResolution || sizeFallback[aspectRatio] || "1280x720";

  const body: Record<string, unknown> = {
    model: config.model_name || "grok-video-3",
    prompt: params.prompt || "",
    aspect_ratio: aspectRatio,
    size: size,
    duration: params.duration || config.duration_seconds || 10,
    images: [] as string[],
  };
  if (params.imageUrl) {
    body.images = [params.imageUrl];
    // 尾帧图：追加到 images 数组（云雾支持多图输入）
    if (params.lastFrameUrl) {
      body.images = [params.imageUrl, params.lastFrameUrl];
    }
  } else if (params.lastFrameUrl) {
    body.images = [params.lastFrameUrl];
  }
  // 参考图：单独字段（风格参考，与首帧/尾帧不同）
  if (params.referenceImageUrl) {
    body.reference_image = params.referenceImageUrl;
  }

  const headers = {
    "Authorization": `Bearer ${config.api_key}`,
    "Content-Type": "application/json",
    "Accept": "application/json",
  };

  console.log(`${YW_LOG} 提交视频: model=${body.model}, prompt=${String(body.prompt).slice(0, 50)}, size=${size}, duration=${body.duration}`);

  const acknowledgement = await videoSubmitOnce(submitUrl, {
    method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  if (!acknowledgement) return videoSubmissionUnknown();
  const { resp, data } = acknowledgement;
  const taskId = videoSubmissionTaskId(yunwuExtract(data, "id", "task_id"), data.id, data.task_id);
  if (!taskId) return videoSubmissionWithoutTask(resp, data, "云雾提交");
  const status = safeStr(yunwuExtract(data, "status"), "processing").toLowerCase();
  return { taskId, status: ["pending", "processing", "submitted"].includes(status) ? "queued" : "processing" };
}

/**
 * 查询补偿：当提交请求超时/网络异常时，尝试确认平台状态。
 * 场景：请求已到达上游并成功创建，但响应在返回途中丢失——此时如果直接判失败，
 * 就会出现"我失败，上游成功"的尴尬情况。
 */
async function yunwuQueryCompensate(
  pollUrl: string,
  apiKey: string,
  _body: Record<string, unknown>,
): Promise<VideoTaskResult | null> {
  try {
    const resp = await fetch(`${pollUrl}?id=health_check`, {
      method: "GET",
      headers: { "Authorization": `Bearer ${apiKey}`, "Accept": "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
    // 平台在线但提交失败 → 真实失败
    // 502/503 → 平台确实不可用
    console.log(`${YW_LOG} 查询补偿: 平台${resp.status < 500 ? "在线" : "不可用"}(${resp.status})`);
    return null;
  } catch {
    console.warn(`${YW_LOG} 查询补偿: 网络不通`);
    return null;
  }
}

async function pollYunwuVideo(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const baseUrl = config.api_endpoint.replace(/\/v1(?:\/.*)?$/, "");
  const pollUrl = `${baseUrl}/v1/video/query?id=${encodeURIComponent(taskId)}`;

  // 轮询请求（15秒超时）
  let resp: Response;
  try {
    resp = await fetch(pollUrl, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${config.api_key}`,
        "Accept": "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    // 网络不可达时返回"处理中"（而非失败），避免误判——下次轮询再检测
    const msg = err instanceof DOMException && err.name === "AbortError"
      ? "轮询超时"
      : "网络不可达";
    // 状态只跟上游：网络不通时不知道上游状态，必须继续等
    return { taskId, status: "processing", progress: null, error: msg };
  }

  // 502/503 不视为任务失败，可能是临时不可用——状态只跟上游
  if (resp.status === 502 || resp.status === 503) {
    return { taskId, status: "processing", progress: null };
  }

  // 429 限流：不判失败，等下次轮询
  if (resp.status === 429) {
    return { taskId, status: "processing", progress: null, error: "轮询限流" };
  }

  // 404：任务不存在——这是上游明确说的，可以判失败
  if (resp.status === 404) {
    return { taskId, status: "failed", error: "上游任务不存在（可能已过期或被清理）" };
  }

  // 其他非200
  if (!resp.ok) {
    const data = await safeParseJson(resp);
    const errMsg = safeStr(data.message || data.error, `云雾轮询 ${resp.status}`);
    throw new Error(errMsg);
  }

  // 安全解析响应
  const data = await safeParseJson(resp);
  const status = safeStr(yunwuExtract(data, "status"), "processing").toLowerCase();

  // 检查 task_failed 等编码错误（HTTP 200 但业务失败）
  const dataCode = safeStr(data.code, "");
  if (dataCode === "task_failed" || dataCode === "error") {
    const errMsg = safeStr(data.message, JSON.stringify(data).slice(0, 200));
    console.warn(`${YW_LOG} 轮询发现上游失败: taskId=${taskId}, ${errMsg}`);
    return { taskId, status: "failed", error: errMsg };
  }

  // 成功态：completed, video_generation_completed, video_upsampling_completed
  if (status === "completed" || status === "video_generation_completed" || status === "video_upsampling_completed") {
    let videoUrl = safeStr(yunwuExtract(data, "video_url"));
    // 部分平台返回顶层 url 字段（如 video_url 为空但 url 有值），补充提取
    if (!videoUrl) {
      videoUrl = safeStr(yunwuExtract(data, "url"));
    }
    if (!videoUrl) {
      // 上游说成功但没给URL——可能是延迟，不判失败，继续等
      console.warn(`${YW_LOG} 上游标记完成但无videoUrl, taskId=${taskId}`);
      return { taskId, status: "processing", progress: null };
    }
    console.log(`${YW_LOG} 视频生成成功: taskId=${taskId}`);
    return { taskId, status: "success", videoUrl };
  }

  // 失败态：failed, error, terminated, cancelled, video_generation_failed, video_upsampling_failed
  // 上游终止/取消也视为失败，需及时反馈用户
  if (normalizeVideoStatus(status) === "failed") {
    // 优先从 data.error 提取，兼容 JSON 对象格式的 error
    let errMsg = "视频生成失败";
    const errorField = data.error;
    if (typeof errorField === "string" && errorField) {
      errMsg = errorField;
    } else if (typeof errorField === "object" && errorField) {
      const errObj = errorField as Record<string, unknown>;
      errMsg = safeStr(errObj.message || errObj.code, JSON.stringify(errorField).slice(0, 200));
    } else if (data.message) {
      errMsg = safeStr(data.message, errMsg);
    }
    // 上游终止/取消时给出明确提示
    if (status === "terminated" || status === "cancelled") {
      errMsg = errMsg || "上游已终止任务";
      if (!errMsg.includes("终止")) errMsg = `上游已终止任务: ${errMsg}`;
    }
    console.warn(`${YW_LOG} 上游失败: taskId=${taskId}, status=${status}, ${errMsg}`);
    return { taskId, status: "failed", error: sanitizeVideoProviderDiagnostic(errMsg),
      ...(["cancelled", "canceled"].includes(status) ? { terminalState: "cancelled" as const } : {}) };
  }

  // 处理中：区分排队和渲染，读取上游进度
  const isQueued = ["pending", "image_downloading"].includes(status);


  // 读取上游返回的 progress（防御性校验）
  const progress = extractVideoTaskProgress({ progress: yunwuExtract(data, "progress") });

  return {
    taskId,
    status: isQueued ? "queued" : "processing",
    progress,
  };
}

/** 自动检测协议类型（根据API地址和模型名） */
// Secure Skill relay: Grok video uses split endpoints.
// Submit: POST {root}/openai/v1/videos
// Poll:   GET  {base}/v1/videos/{id}
function secureSkillVideoSize(aspectRatio?: string, resolution?: string): string {
  if (resolution && /^\d+x\d+$/i.test(resolution)) return resolution;
  const ratio = aspectRatio || "16:9";
  const sizeMap: Record<string, string> = {
    "16:9": "1280x720",
    "9:16": "720x1280",
    "1:1": "1024x1024",
    "4:3": "960x720",
    "3:4": "720x960",
  };
  return sizeMap[ratio] || "1280x720";
}

function secureSkillSeconds(config: VideoModelConfig, params: VideoGenerateParams): number {
  return exactNativeIntegerDuration(config, params);
}

function secureSkillStatus(status: string): VideoTaskResult["status"] {
  const normalized = status.trim().toLowerCase();
  if (["done", "completed", "succeed", "succeeded", "success"].includes(normalized)) return "success";
  if ([
    "failed", "error", "cancelled", "canceled", "terminated",
    "expired", "timeout", "timed_out", "rejected",
  ].includes(normalized)) return "failed";
  if (["queued", "pending"].includes(normalized)) return "queued";
  return "processing";
}

function secureSkillGet(obj: unknown, path: string): unknown {
  let current = obj;
  for (const key of path.split(".")) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

export function extractVideoTaskProgress(data: Record<string, unknown>): number | null {
  const paths = [
    "progress", "progress_pct", "progress_percent",
    "data.progress", "data.progress_pct", "data.progress_percent",
    "data.task.progress", "task.progress", "output.progress",
    "result.progress", "content.progress", "metadata.progress",
  ];
  for (const path of paths) {
    const raw = secureSkillGet(data, path);
    const normalized = typeof raw === "string" ? raw.trim().replace(/%$/u, "") : raw;
    if (normalized === "" || (typeof normalized !== "number" && typeof normalized !== "string")) continue;
    const value = Number(normalized);
    if (Number.isFinite(value) && value >= 0 && value <= 100) return value;
  }
  return null;
}

function secureSkillVideoUrl(data: Record<string, unknown>): string {
  const candidates = [
    "content.video_url",
    "video.url",
    "video_url",
    "url",
    "data.video.url",
    "data.video_url",
    "data.url",
    "output.url",
    "output.0.url",
  ];
  for (const path of candidates) {
    const value = secureSkillGet(data, path);
    if (typeof value === "string" && value) return value;
  }
  return "";
}

export function storyboardGrokPlan(config: VideoModelConfig, params: VideoGenerateParams) {
  const modelName = config.model_name || config.id || config.name;
  const grokResolution = params.resolutionTier || "720p";
  const seconds = config.protocol_type === "secure_skill_grok_video" ? secureSkillSeconds(config, params) : 0;
  const group = String(config.api_protocol_config?.provider_group_id);
  const storyboardGrok = params.storyboardBoardReference === true
    && config.protocol_type === "secure_skill_grok_video";
  const panelRoute = storyboardGrok && ["27", "72"].includes(group)
    && /^grok-imagine-video-1\.5(?:-preview)?$/iu.test(modelName)
    && !/第\s*[六七八九十6-9]\s*格|第\s*\d{2,}\s*格|\bFrame\s*(?:[6-9]|\d{2,})\b/iu.test(params.prompt);
  const fiveShots = panelRoute && seconds === 15
    && /五格分镜|[下底]方(?:通宽|全宽)|[下底]方通栏|five-panel storyboard/iu.test(params.prompt)
    && ["1一", "2二", "3三", "4四", "5五"].every(n =>
      new RegExp("第\\s*[" + n + "]\\s*格|\\bFrame\\s*" + n[0] + "\\b", "iu").test(params.prompt));
  const fourShots = panelRoute && !fiveShots && !/\bFrame\s*5\b/iu.test(params.prompt)
    && ["1一", "2二", "3三", "4四"].every(n => new RegExp("第\\s*[" + n + "]\\s*格", "u").test(params.prompt)
      || (/四格分镜|四镜三|四宫格|four-panel storyboard/iu.test(params.prompt)
        && new RegExp("\\bFrame\\s*" + n[0] + "\\b", "iu").test(params.prompt)))
    && !/第\s*[五六七八九十5-9]\s*格|[五5]宫?格|第\s*\d{2,}\s*格/u.test(params.prompt);
  const referenceBoard = storyboardGrok && group === "72"
    && modelName === "grok-imagine-video-1.5" && grokResolution === "720p"
    && seconds > 0 && seconds <= 10
    && (fourShots || /整板|分镜板|四宫格|四格|第[一1]格|storyboard|contact sheet/i.test(params.prompt));
  return { fourShots, fiveShots, referenceBoard };
}

async function generateSecureSkillGrokVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const modelName = config.model_name || config.id || config.name;
  const referenceImage = params.imageUrl || params.referenceImageUrl || params.imageUrls?.[0] || "";
  const h3Images = uniquePublicUrls([
    params.imageUrl,
    params.referenceImageUrl,
    params.lastFrameUrl,
    ...(params.imageUrls || []),
  ], Math.max(1, Math.min(9, Number(config.api_protocol_config?.max_reference_images) || 9)));
  const h3Audios = uniquePublicUrls([
    params.audioUrl,
    ...(params.audioUrls || []),
  ], Math.max(0, Math.min(3, Number(config.api_protocol_config?.max_reference_audios) || 3)));
  const isPreview = /preview/i.test(modelName);
  if (isPreview && !referenceImage) {
    return {
      taskId: "",
      status: "failed",
      error: "grok-imagine-video-1.5-preview requires a reference image.",
    };
  }

  const requestedResolution = params.resolutionTier || "720p";
  const isMiniMaxH3 = /^minimax-h3$/i.test(modelName);
  const configuredH3MinimumImages = Number(config.api_protocol_config?.required_reference_images);
  const requiredH3Images = Number.isFinite(configuredH3MinimumImages)
    ? Math.max(0, Math.round(configuredH3MinimumImages))
    : 1;
  if (isMiniMaxH3 && h3Images.length < requiredH3Images) {
    return {
      taskId: "",
      status: "failed",
      error: `MiniMax H3 至少需要 ${requiredH3Images} 张可公开访问的 HTTPS 参考图。`,
    };
  }
  if (isMiniMaxH3 && params.sourceVideoUrl) {
    return {
      taskId: "",
      status: "failed",
      error: "MiniMax H3 不接收参考视频；请使用文生、参考图或参考音频模式。",
    };
  }
  if (isMiniMaxH3 && Array.from(params.prompt.trim()).length > 2000) {
    return {
      taskId: "",
      status: "failed",
      error: "MiniMax H3 的视频提示词不能超过 2000 个字符，请精简动作、运镜和声音指令后重试。",
    };
  }

  // Grok 1.5 / 1.5-preview 的文生和单图生均支持 1080p；只有多参考模式最高 720p。
  // 当前画布使用 image 单图字段，因此不能把合法的 1080p 错误降成 720p。
  const supports1080p = /^grok-imagine-video-1\.5(?:-preview)?$/i.test(modelName);
  const grokResolution = requestedResolution === "1080p" && !supports1080p
    ? "720p"
    : requestedResolution;
  // MiniMax H3 的实时契约只接受 720p / 2k / 4k；它没有 1080p 档。
  // UI 使用更易读的 2K，提交时必须转为上游要求的小写 2k。
  // 旧页面或历史卡片若仍携带 1080p，安全收敛到默认 2k，避免继续产生 400 提交失败。
  const normalizedH3Resolution = ["720p", "2k", "4k"].includes(requestedResolution.toLowerCase())
    ? requestedResolution.toLowerCase()
    : "2k";
  const body: Record<string, unknown> = isMiniMaxH3
    ? (() => {
        const h3Body: Record<string, unknown> = {
          model: "minimax-h3",
          prompt: params.prompt,
          duration: secureSkillSeconds(config, params),
          resolution: normalizedH3Resolution,
          ratio: params.aspectRatio || "16:9",
        };
        if (config.api_protocol_config?.prompt_optimize === true) h3Body.prompt_optimize = true;
        if (h3Images.length > 0) h3Body.image_urls = h3Images;
        if (h3Audios.length > 0) h3Body.audio_urls = h3Audios;
        return h3Body;
      })()
    : {
        model: modelName,
        prompt: params.prompt,
        seconds: secureSkillSeconds(config, params),
        size: secureSkillVideoSize(params.aspectRatio, params.resolution),
        resolution: grokResolution,
      };

  if (referenceImage && !isMiniMaxH3) {
    // A whole storyboard is a guide, not the opening frame. G27 is a
    // single-image 15s offer. G72 supports the <=10s, 720p reference path.
    const { fourShots, fiveShots, referenceBoard } = storyboardGrokPlan(config, params);
    if (referenceBoard) {
      const panels = fourShots ? await params.prepareStoryboardPanels?.() : null;
      if (panels && (panels.length !== 4 || !panels.every(url => isPublicHttpsVideoAssetUrl(url)))) {
        throw new Error("分镜图片段不完整，视频尚未提交。");
      }
      body.reference_images = (panels || [referenceImage]).map(url => ({ url }));
      if (panels) {
        body.prompt = "四张参考图依次对应四段动作。按时间顺序在同一个全屏场景中表演，画面从第一张所示的动作开始。\n"
          + params.prompt.replace(/第\s*([一二三四1234])\s*格/gu, "参考图$1").replace(/\bFrame\s*([1-4])\b/giu, "参考图$1");
      }
    } else {
      // A first-frame endpoint animates the literal image. Only substitute an
      // authenticated, confidently segmented board. Keep the order and quote.
      const start = fiveShots ? await params.prepareStoryboardPanels?.(true, 5) : fourShots ? await params.prepareStoryboardPanels?.(true) : null;
      if (fiveShots && !start) throw new Error("五格分镜首帧未能安全提取，视频尚未提交。");
      if (start && (start.length !== 1 || !isPublicHttpsVideoAssetUrl(start[0]))) {
        throw new Error("分镜首帧准备异常，视频尚未提交。");
      }
      body.input_reference = { image_url: start?.[0] ?? referenceImage };
      if (start && fiveShots) {
        body.prompt = "首帧对应第一镜，顺势演到第一镜末尾。后四镜按时间切换，全程单一全屏画面。延续人物、毛色、空间和同一件实物。除非动作明确改变，穿戴物始终贴在原身体部位，手持物不换手，不另生一件。末镜先完成指定动作，再停在结果上。\n"
          + params.prompt.replace(/五格分镜[，, ]*下方(?:通宽|全宽)第[五5]格[。.]?|five-panel storyboard[,. ]+full-width frame 5[.]?/giu, "")
            .replace(/第\s*([一二三四五12345])\s*格/gu, "第$1镜").replace(/\bFrame\s*([1-5])\b/giu, "Shot $1");
      } else if (start) {
        body.prompt = "首帧是第一段动作的起点。按下文的四段动作顺序连续演绎，全程只有一个全屏画面，保持角色和场景连贯。\n"
          + params.prompt.replace(/第\s*([一二三四1234])\s*格/gu, "第$1段动作");
      }
    }
  }

  const idempotencyKey = secureSkillProviderRequestKey(params);
  const primarySubmitUrl = isMiniMaxH3
    ? buildOpenAIEndpoint(config.api_endpoint, "videos")
    : buildApiRootEndpoint(config.api_endpoint, "/openai/v1/videos");
  const acknowledgement = await videoSubmitOnce(primarySubmitUrl, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...secureSkillIdempotencyHeaders(idempotencyKey),
    },
    body: JSON.stringify(body), signal: AbortSignal.timeout(180_000),
  });
  if (!acknowledgement) {
    return videoSubmissionUnknown(secureSkillSubmissionReceipt(primarySubmitUrl, idempotencyKey));
  }
  const { resp, data } = acknowledgement;
  const submissionReceipt = secureSkillSubmissionReceipt(primarySubmitUrl, idempotencyKey, acknowledgement);
  const taskId = secureSkillTaskIdFromBody(data)
    || secureSkillTaskIdFromLocation(resp.headers.get("Location"), primarySubmitUrl);
  if (!taskId) return videoSubmissionWithoutTask(resp, data, "Secure Skill video API", submissionReceipt);

  const status = secureSkillStatus(String(data.status || secureSkillGet(data, "data.status") || "queued"));
  return {
    taskId,
    status,
    videoUrl: secureSkillVideoUrl(data) || undefined,
    progress: extractVideoTaskProgress(data),
  };
}

async function generateSecureSkillKlingVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const body = secureSkillKlingBody(config, params);
  const submitUrl = buildOpenAIEndpoint(config.api_endpoint, "videos");
  const idempotencyKey = secureSkillProviderRequestKey(params);
  // The provider warns that replay creates a new task. Submit exactly once.
  const acknowledgement = await videoSubmitOnce(submitUrl, {
    method: "POST", headers: { Authorization: `Bearer ${config.api_key}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(180_000),
  });
  if (!acknowledgement) return videoSubmissionUnknown(secureSkillSubmissionReceipt(submitUrl, idempotencyKey));
  const { resp, data } = acknowledgement;
  const receipt = secureSkillSubmissionReceipt(submitUrl, idempotencyKey, acknowledgement);
  const taskId = secureSkillTaskIdFromBody(data) || secureSkillTaskIdFromLocation(resp.headers.get("Location"), submitUrl);
  if (!taskId) return videoSubmissionWithoutTask(resp, data, "Secure Skill Kling", receipt);
  const videoUrl = secureSkillVideoUrl(data);
  const status = secureSkillStatus(String(data.status || "queued"));
  return { taskId, status: status === "success" && !videoUrl ? "processing" : status, videoUrl: videoUrl || undefined, progress: extractVideoTaskProgress(data) };
}

async function generateSecureSkillEnterpriseVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const modelName = config.model_name || config.id || config.name;
  const duration = exactNativeIntegerDuration(config, params);
  const images = uniquePublicUrls([
    params.imageUrl,
    params.referenceImageUrl,
    params.lastFrameUrl,
    ...(params.imageUrls || []),
  ], Math.max(0, Math.min(9, Number(config.api_protocol_config?.max_reference_images) || 9)));
  const audios = uniquePublicUrls([
    params.audioUrl,
    ...(params.audioUrls || []),
  ], Math.max(0, Math.min(3, Number(config.api_protocol_config?.max_reference_audios) || 3)));

  if (params.sourceVideoUrl) {
    return {
      taskId: "",
      status: "failed",
      error: "Secure Skill 企业视频分组不支持参考视频，请使用文生、参考图片或参考音频模式。",
    };
  }

  const isSeedance25 = modelName.toLowerCase() === "seedance-2.5";
  const body: Record<string, unknown> = isSeedance25
    ? {
        model: modelName,
        prompt: params.prompt,
        seconds: duration,
        resolution: "720p",
        aspect_ratio: params.aspectRatio || "16:9",
      }
    : {
        model: modelName,
        prompt: params.prompt,
        duration,
        aspect_ratio: params.aspectRatio || "16:9",
      };
  if (isSeedance25) {
    if (images.length > 0) body.images = images;
    if (audios.length > 0) body.audios = audios;
  } else {
    if (images.length > 0) {
      body.image_url = images[0];
      if (images.length > 1) body.extra_images = images.slice(1);
    }
    if (audios.length > 0) body.extra_audios = audios;
  }

  const providerRequestKey = secureSkillProviderRequestKey(params);
  const submitUrl = buildOpenAIEndpoint(config.api_endpoint, "videos");
  const acknowledgement = await videoSubmitOnce(submitUrl, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...secureSkillIdempotencyHeaders(providerRequestKey),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  if (!acknowledgement) {
    return videoSubmissionUnknown(secureSkillSubmissionReceipt(submitUrl, providerRequestKey));
  }
  const { resp, data } = acknowledgement;
  const submissionReceipt = secureSkillSubmissionReceipt(submitUrl, providerRequestKey, acknowledgement);
  const taskId = secureSkillTaskIdFromBody(data)
    || secureSkillTaskIdFromLocation(resp.headers.get("Location"), submitUrl, ["videos"]);
  if (!taskId) return videoSubmissionWithoutTask(resp, data, "Secure Skill enterprise video API", submissionReceipt);
  return {
    taskId,
    status: secureSkillStatus(String(data.status || secureSkillGet(data, "data.status") || "queued")),
    videoUrl: secureSkillVideoUrl(data) || undefined,
    progress: extractVideoTaskProgress(data),
  };
}

async function generateSecureSkillSeedance(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const body = seedanceRelayBody(config, params);
  const providerRequestKey = secureSkillProviderRequestKey(params);
  const submitUrl = buildOpenAIEndpoint(config.api_endpoint, "videos");
  const acknowledgement = await videoSubmitOnce(submitUrl, {
    method: "POST", headers: {
      Authorization: "Bearer " + config.api_key,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...secureSkillIdempotencyHeaders(providerRequestKey),
    },
    body: JSON.stringify(body), signal: AbortSignal.timeout(60_000),
  });
  if (!acknowledgement) {
    return videoSubmissionUnknown(secureSkillSubmissionReceipt(submitUrl, providerRequestKey));
  }
  const { resp, data } = acknowledgement;
  const submissionReceipt = secureSkillSubmissionReceipt(submitUrl, providerRequestKey, acknowledgement);
  const taskId = secureSkillTaskIdFromBody(data)
    || secureSkillTaskIdFromLocation(resp.headers.get("Location"), submitUrl, ["videos"]);
  if (!taskId) return videoSubmissionWithoutTask(resp, data, "Seedance relay", submissionReceipt);
  return { taskId, status: secureSkillStatus(String(data.status || "queued")), videoUrl: secureSkillVideoUrl(data) || undefined, progress: extractVideoTaskProgress(data) };
}

function h3Diagnostic(value: unknown): string {
  return sanitizeVideoProviderDiagnostic(value).replace(/https?:\/\/[^\s"'<>]+/giu, "[url-redacted]");
}

// A request trace is not a video task. Only accept the two task identifiers.
function h3ReceiptId(data: Record<string, unknown>): string {
  for (const { record } of secureSkillReceiptRecords(data)) {
    if (record.task_id != null || record.id != null) return secureSkillReceiptTaskId(record.task_id ?? record.id);
  }
  return "";
}

async function generateSecureSkillVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const h3 = isSecureSkillH3Reference(config);
  if (!h3 && !isSecureSkillNativeVideoModel(config.model_name)) return generateSecureSkillGrokVideo(config, params);
  const body = h3 ? secureSkillH3ReferenceBody(config, params) : secureSkillNativeVideoBody(config, params);
  const providerRequestKey = secureSkillProviderRequestKey(params);
  const submitUrl = h3 ? SECURE_SKILL_H3_REFERENCE_SUBMIT : buildOpenAIEndpoint(config.api_endpoint, "videos");
  const acknowledgement = await videoSubmitOnce(submitUrl, {
    method: "POST",
    ...(h3 ? { redirect: "error" as const } : {}),
    headers: { Authorization: `Bearer ${config.api_key}`, "Content-Type": "application/json", Accept: "application/json",
      ...(h3 ? secureSkillIdempotencyHeaders(providerRequestKey) : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  const receipt = secureSkillSubmissionReceipt(submitUrl, providerRequestKey, acknowledgement || undefined);
  if (!acknowledgement) return videoSubmissionUnknown(receipt);
  const { resp, data } = acknowledgement;
  const taskId = h3 ? h3ReceiptId(data) : secureSkillTaskIdFromBody(data)
    || secureSkillTaskIdFromLocation(resp.headers.get("Location"), submitUrl, ["videos"]);
  if (!taskId) {
    if (h3 && (resp.status === 408 || resp.status === 502)) return videoSubmissionUnknown(receipt);
    const result = videoSubmissionWithoutTask(resp, data, "Secure Skill native video API", receipt);
    return h3 && result.error ? { ...result, error: h3Diagnostic(result.error) } : result;
  }
  const status = secureSkillStatus(String(data.status || secureSkillGet(data, "data.status") || "queued"));
  if (h3 && status === "failed") {
    const reason = secureSkillGet(data, "error.message") || data.error || data.message || "H3 视频生成失败";
    return { taskId, status, error: h3Diagnostic(reason) };
  }
  const videoUrl = h3 && status !== "success" ? "" : secureSkillVideoUrl(data);
  return { taskId, status: status === "success" && !videoUrl ? "processing" : status, videoUrl: videoUrl || undefined, progress: extractVideoTaskProgress(data) };
}

async function generateSecureSkillDoubaoSeedance(
  config: VideoModelConfig,
  params: VideoGenerateParams,
): Promise<VideoTaskResult> {
  const body = doubaoSeedanceTaskBody(config, params);
  const direct = isDirectArkSeedance(config);
  const providerRequestKey = secureSkillProviderRequestKey(params);
  const submitUrl = buildApiRootEndpoint(config.api_endpoint, "/api/v3/contents/generations/tasks");
  const acknowledgement = await videoSubmitOnce(
    submitUrl,
    {
      method: "POST",
      ...(direct ? { redirect: "error" as const } : {}),
      headers: {
        Authorization: `Bearer ${config.api_key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...secureSkillIdempotencyHeaders(providerRequestKey),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    },
  );
  if (!acknowledgement) {
    return videoSubmissionUnknown(secureSkillSubmissionReceipt(submitUrl, providerRequestKey));
  }
  const { resp, data } = acknowledgement;
  const submissionReceipt = secureSkillSubmissionReceipt(submitUrl, providerRequestKey, acknowledgement);
  const taskId = secureSkillTaskIdFromBody(data)
    || secureSkillTaskIdFromLocation(resp.headers.get("Location"), submitUrl, ["tasks"]);
  if (!taskId) return videoSubmissionWithoutTask(resp, data, "Seedance 渠道任务协议", submissionReceipt);
  return {
    taskId,
    usage: parseVideoTokenUsage(data),
    status: secureSkillStatus(String(data.status || "queued")),
    videoUrl: secureSkillVideoUrl(data) || undefined,
    progress: extractVideoTaskProgress(data),
  };
}

// A rejected status GET is not a provider-declared failure of the original POST.
// Never propagate the transport body as a generation verdict or retry instruction.
function unavailableVideoQuery(taskId: string, status: number): VideoTaskResult {
  return { taskId, status: "processing", progress: null, queryHttpStatus: status,
    error: status === 401 || status === 403
      ? "原任务状态查询权限异常，请联系管理员核对，勿重复生成"
      : status === 429 ? "原任务查询受到限流（HTTP 429），后台将稍后重试查询"
      : status ? `原任务状态暂不可读（HTTP ${status}），后台将重试查询` : "暂未取得原任务状态，后台将重试查询" };
}

async function pollSecureSkillDoubaoSeedance(
  config: VideoModelConfig,
  taskId: string,
): Promise<VideoTaskResult> {
  const direct = isDirectArkSeedance(config);
  const resp = await fetch(
    buildApiRootEndpoint(
      config.api_endpoint,
      `/api/v3/contents/generations/tasks/${encodeURIComponent(taskId)}`,
    ),
    {
      method: "GET",
      ...(direct ? { redirect: "error" as const } : {}),
      headers: { Authorization: `Bearer ${config.api_key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
    },
  );
  const data = await resp.json().catch(() => null) as Record<string, unknown> | null;
  if (!resp.ok) return unavailableVideoQuery(taskId, resp.status);
  if (!data || typeof data !== "object" || Array.isArray(data))
    return { taskId, status: "processing", progress: null, error: "VIDEO_TASK_RECEIPT_UNREADABLE", queryHttpStatus: 0 };
  const receiptId = secureSkillTaskIdFromBody(data);
  if (receiptId && receiptId !== taskId) {
    return { taskId, status: "processing", progress: null, error: "VIDEO_TASK_RECEIPT_ID_MISMATCH" };
  }
  const status = secureSkillStatus(String(data.status || "processing"));
  const videoUrl = secureSkillVideoUrl(data);
  if (status === "success" && !videoUrl) return { taskId, status: "processing", progress: null };
  const error = typeof data.error === "string"
    ? data.error
    : (data.error as Record<string, unknown> | undefined)?.message;
  return {
    taskId,
    status,
    videoUrl: videoUrl || undefined,
    usage: parseVideoTokenUsage(data),
    error: status === "failed" ? String(error || data.message || "Seedance 视频生成失败") : undefined,
    progress: extractVideoTaskProgress(data),
  };
}

async function pollSecureSkillGrokVideo(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const h3 = isSecureSkillH3Reference(config);
  if (h3 && (!taskId || secureSkillReceiptTaskId(taskId) !== taskId)) throw Error("H3_TASK_ID_INVALID");
  const pollUrl = h3 ? SECURE_SKILL_H3_REFERENCE_SUBMIT + "/" + encodeURIComponent(taskId)
    : buildOpenAIEndpoint(config.api_endpoint, `videos/${encodeURIComponent(taskId)}`);
  const resp = await fetch(pollUrl, {
    method: "GET",
    ...(h3 ? { redirect: "error" as const } : {}),
    headers: { "Authorization": `Bearer ${config.api_key}` },
    signal: AbortSignal.timeout(30_000),
  });

  const data = await resp.json().catch(() => null) as Record<string, unknown> | null;
  if (!resp.ok) return unavailableVideoQuery(taskId, resp.status);
  if (!data || typeof data !== "object" || Array.isArray(data))
    return { taskId, status: "processing", progress: null, error: "VIDEO_TASK_RECEIPT_UNREADABLE", queryHttpStatus: 0 };
  const status = secureSkillStatus(String(data.status || secureSkillGet(data, "data.status") || "processing"));
  if (config.protocol_type === "secure_skill_kling_video"
    || (config.protocol_type === "secure_skill_video" && isSecureSkillNativeVideoModel(config.model_name))) {
    const receiptId = secureSkillTaskIdFromBody(data);
    if (receiptId && receiptId !== taskId) return { taskId, status: "processing", progress: null, error: "VIDEO_TASK_RECEIPT_ID_MISMATCH" };
  }
  if (h3 && secureSkillReceiptRecords(data).some(({ record }) =>
    (record.task_id != null || record.id != null) && secureSkillReceiptTaskId(record.task_id ?? record.id) !== taskId))
    return { taskId, status: "processing", progress: null, error: "VIDEO_TASK_RECEIPT_ID_MISMATCH" };
  const videoUrl = h3 && status !== "success" ? "" : secureSkillVideoUrl(data);
  const error = typeof data.error === "string"
    ? data.error
    : (data.error as Record<string, unknown> | undefined)?.message;

  if (status === "success" && !videoUrl) {
    return { taskId, status: "processing", progress: null };
  }

  return {
    taskId,
    status,
    videoUrl: videoUrl || undefined,
    error: status === "failed" ? (h3 ? h3Diagnostic : String)(error || data.message || "Video generation failed") : undefined,
    progress: extractVideoTaskProgress(data),
  };
}

function secureSkillFlowJobUrl(data: Record<string, unknown>): string {
  const candidates = [
    "video.url",
    "video_url",
    "url",
    "data.video.url",
    "data.video_url",
    "data.url",
    "output.0.url",
    "output.0.video_url",
    "output.url",
    "output.video_url",
    "result.url",
    "result.video_url",
  ];
  for (const path of candidates) {
    const value = secureSkillGet(data, path);
    if (typeof value === "string" && value) return value;
  }
  return "";
}

async function generateSecureSkillFlowJob(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const modelName = config.model_name || config.id || config.name;
  const isOmniEdit = /omni_video_edit/i.test(modelName);
  const isOmni = /^omni$/i.test(modelName);
  const isOmniFlash = /^omni-1\.2-flash$/i.test(modelName);
  const isVeoQuality = /^veo_(?:fast|lite|quan)$/i.test(modelName);
  const isVeo = /^veo_3_1_/i.test(modelName) || isVeoQuality;
  const isVeoText = /^veo_3_1_t2v(?:_|$)/i.test(modelName);
  const isVeoInterpolation = /^veo_3_1_interpolation_/i.test(modelName);
  const isVeoImage = /^veo_3_1_i2v_/i.test(modelName);
  const isVeoReference = /^veo_3_1_r2v(?:_|$)/i.test(modelName);
  if (isOmniEdit && !/^https:\/\//i.test(params.sourceVideoUrl || "")) {
    return {
      taskId: "",
      status: "failed",
      error: "omni_video_edit 必须提供一条可公开访问的 HTTPS 源视频 URL，输出时长由源视频决定。",
    };
  }
  if (!isOmniEdit && params.sourceVideoUrl) {
    return {
      taskId: "",
      status: "failed",
      error: "当前 Flow 模型不接收源视频；如需编辑视频，请选择 Omni Video Edit。",
    };
  }

  const aspectRatio = params.aspectRatio || "16:9";
  const protocolConfig = config.api_protocol_config || {};
  const maxReferences = Math.max(1, Math.min(7, Number(protocolConfig.max_reference_images) || 5));
  let referenceImages = uniquePublicUrls([
    params.imageUrl,
    params.referenceImageUrl,
    params.lastFrameUrl,
    ...(params.imageUrls || []),
  ], maxReferences);
  const orderedFrames = isVeoInterpolation || Boolean(params.lastFrameUrl && (isVeoQuality || isVeoImage));
  if (orderedFrames) {
    // First and last frames are positional inputs. The same image in both slots
    // is valid (for a loop), and unrelated references cannot fill a missing slot.
    referenceImages = [
      ...uniquePublicUrls([params.imageUrl], 1),
      ...uniquePublicUrls([params.lastFrameUrl], 1),
    ];
  }
  if (isVeoText) referenceImages = [];
  const minimumImages = orderedFrames ? 2 : (isVeoImage || isVeoReference ? 1 : 0);
  if (referenceImages.length < minimumImages) {
    return {
      taskId: "",
      status: "failed",
      error: orderedFrames
        ? "当前 VEO 首尾帧模型需要首帧和尾帧两张图片。"
        : "当前 VEO 图生/参考图模型至少需要一张参考图。",
    };
  }

  const content: Array<Record<string, unknown>> = [{ type: "text", text: params.prompt }];
  referenceImages.forEach((url) => {
    content.push({ type: "image_url", image_url: { url } });
  });

  const body: Record<string, unknown> = {
    model: modelName,
    messages: [{ role: "user", content: referenceImages.length > 0 ? content : params.prompt }],
    stream: false,
  };

  if (params.sourceVideoUrl) {
    body.video_url = params.sourceVideoUrl;
  } else if (isOmni || isOmniFlash || isVeo) {
    const tier = params.resolutionTier?.toLowerCase();
    const omniGeneration = isOmni || isOmniFlash;
    body.generationConfig = {
      videoConfig: {
        aspectRatio,
        // Veo jobs have fixed duration. Omni generations require the selected seconds.
        ...(omniGeneration ? { duration: params.duration || config.duration_seconds || 8 } : {}),
        ...(omniGeneration && tier ? { resolution: tier } : {}),
      },
    };
    if (isVeo) body.resolution = isVeoQuality && tier ? tier : "720p";
    if (orderedFrames && !isVeoInterpolation) body.mode = "image";
  }

  const providerRequestKey = secureSkillProviderRequestKey(params);
  const submitUrl = buildOpenAIEndpoint(config.api_endpoint, "jobs");
  const acknowledgement = await videoSubmitOnce(submitUrl, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...secureSkillIdempotencyHeaders(providerRequestKey),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  if (!acknowledgement) {
    return videoSubmissionUnknown(secureSkillSubmissionReceipt(submitUrl, providerRequestKey));
  }
  const { resp, data } = acknowledgement;
  const submissionReceipt = secureSkillSubmissionReceipt(submitUrl, providerRequestKey, acknowledgement);
  const taskId = secureSkillTaskIdFromBody(data)
    || secureSkillTaskIdFromLocation(resp.headers.get("Location"), submitUrl, ["jobs"]);
  if (!taskId) return videoSubmissionWithoutTask(resp, data, "Secure Skill Flow Jobs API", submissionReceipt);
  const status = secureSkillStatus(String(data.status || secureSkillGet(data, "data.status") || "queued"));
  return {
    taskId,
    status,
    videoUrl: secureSkillFlowJobUrl(data) || undefined,
    progress: extractVideoTaskProgress(data),
  };
}

async function pollSecureSkillFlowJob(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const resp = await fetch(buildOpenAIEndpoint(config.api_endpoint, `jobs/${encodeURIComponent(taskId)}`), {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Accept": "application/json",
    },
    signal: AbortSignal.timeout(30_000),
  });
  const data = await resp.json().catch(() => null) as Record<string, unknown> | null;
  if (!resp.ok) return unavailableVideoQuery(taskId, resp.status);
  if (!data || typeof data !== "object" || Array.isArray(data))
    return { taskId, status: "processing", progress: null, error: "VIDEO_TASK_RECEIPT_UNREADABLE", queryHttpStatus: 0 };
  const receiptId = secureSkillTaskIdFromBody(data);
  if (receiptId && receiptId !== taskId)
    return { taskId, status: "processing", progress: null, error: "VIDEO_TASK_RECEIPT_ID_MISMATCH", queryHttpStatus: 0 };
  const status = secureSkillStatus(String(data.status || secureSkillGet(data, "data.status") || "processing"));
  const videoUrl = secureSkillFlowJobUrl(data);
  const error = typeof data.error === "string"
    ? data.error
    : (data.error as Record<string, unknown> | undefined)?.message || data.message;
  if (status === "success" && !videoUrl) {
    return { taskId, status: "processing", progress: extractVideoTaskProgress(data) };
  }
  return {
    taskId,
    status,
    videoUrl: videoUrl || undefined,
    error: status === "failed" ? String(error || "Video job failed") : undefined,
    progress: extractVideoTaskProgress(data),
  };
}

function secureSkillWan3Resolution(value?: string): "480P" | "720P" | "1080P" {
  const normalized = String(value || "720P").trim().toUpperCase();
  if (normalized === "480P" || normalized === "720P" || normalized === "1080P") return normalized;
  throw new Error("WAN3_RESOLUTION_UNSUPPORTED");
}

function secureSkillWan3StandardBody(config: VideoModelConfig, params: VideoGenerateParams) {
  const modelName = config.model_name || config.id || config.name;
  const media = secureSkillWan3Media(config, params);
  const duration = exactNativeIntegerDuration(config, params);
  if (duration < 2 || duration > 30) throw new Error("WAN3_NATIVE_DURATION_2_30_REQUIRED");
  const resolution = secureSkillWan3Resolution(params.resolutionTier || params.resolution);
  if (params.resolutionTier && params.resolution && secureSkillWan3Resolution(params.resolution) !== resolution) {
    throw new Error("WAN3_RESOLUTION_CONFLICT");
  }

  const body: Record<string, unknown> = {
    model: modelName,
    prompt: params.prompt,
    resolution,
    ratio: params.aspectRatio || "16:9",
    duration,
    prompt_extend: false,
  };
  if (media.length > 0) body.media = media;
  return body;
}

async function generateSecureSkillWan3Video(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const dashscope = isSecureSkillWan3Dashscope(config);
  const body = dashscope ? secureSkillWan3DashscopeBody(config, params) : secureSkillWan3StandardBody(config, params);
  const providerRequestKey = secureSkillProviderRequestKey(params);
  const headers: Record<string, string> = {
    "Authorization": `Bearer ${config.api_key}`,
    "Content-Type": "application/json",
    "Accept": "application/json",
    ...secureSkillIdempotencyHeaders(providerRequestKey, true),
    ...(dashscope ? { "X-DashScope-Async": "enable" } : {}),
  };
  const submitUrl = dashscope ? WAN3_DASHSCOPE_SUBMIT : buildOpenAIEndpoint(config.api_endpoint, "videos/generations");
  const acknowledgement = await videoSubmitOnce(submitUrl, {
    method: "POST",
    ...(dashscope ? { redirect: "error" as const } : {}),
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  if (!acknowledgement) {
    return videoSubmissionUnknown(secureSkillSubmissionReceipt(submitUrl, providerRequestKey));
  }
  const { resp, data } = acknowledgement;
  const submissionReceipt = secureSkillSubmissionReceipt(submitUrl, providerRequestKey, acknowledgement);
  // A DashScope request_id or Location alone never identifies an accepted task.
  const taskId = dashscope ? secureSkillReceiptTaskId(secureSkillGet(data, "output.task_id"))
    : secureSkillTaskIdFromBody(data)
      || secureSkillTaskIdFromLocation(resp.headers.get("Location"), submitUrl, ["tasks", "videos"]);
  if (!taskId) return videoSubmissionWithoutTask(resp, data, "Secure Skill Wan3 API", submissionReceipt);
  if (dashscope) {
    const status = secureSkillStatus(String(secureSkillGet(data, "output.task_status") || "PENDING"));
    // The shared status endpoint provides the deliverable, even for a fast completion.
    return { taskId, status: status === "success" ? "processing" : status,
      ...(status === "failed" ? { error: "Wan3 video generation failed" } : {}) };
  }
  return {
    taskId,
    status: secureSkillStatus(String(data.status || secureSkillGet(data, "data.status") || "queued")),
    videoUrl: secureSkillVideoUrl(data) || undefined,
    progress: extractVideoTaskProgress(data),
  };
}

async function pollSecureSkillWan3Video(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const dashscope = isSecureSkillWan3Dashscope(config);
  if (dashscope && (!taskId || secureSkillReceiptTaskId(taskId) !== taskId)) throw Error("WAN3_TASK_ID_INVALID");
  const pollPath = `videos/tasks/${encodeURIComponent(taskId)}`;
  const resp = await fetch(dashscope ? WAN3_DASHSCOPE_ORIGIN + "/v1/" + pollPath : buildOpenAIEndpoint(config.api_endpoint, pollPath), {
    method: "GET",
    ...(dashscope ? { redirect: "error" as const } : {}),
    headers: { "Authorization": `Bearer ${config.api_key}`, "Accept": "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  const data = await resp.json().catch(() => null) as Record<string, unknown> | null;
  if (!resp.ok) return unavailableVideoQuery(taskId, resp.status);
  if (!data || typeof data !== "object" || Array.isArray(data))
    return { taskId, status: "processing", progress: null, error: "VIDEO_TASK_RECEIPT_UNREADABLE", queryHttpStatus: 0 };
  if (dashscope && [data.task_id, data.id].some(value => value != null && secureSkillReceiptTaskId(value) !== taskId)) {
    return { taskId, status: "processing", progress: null, error: "VIDEO_TASK_RECEIPT_ID_MISMATCH" };
  }
  const status = secureSkillStatus(String(data.status || (!dashscope && secureSkillGet(data, "data.status")) || "processing"));
  const videoUrl = dashscope
    ? (status === "success" ? [data.video_url, data.url, data.download_url].find((value): value is string => typeof value === "string" && !!value.trim()) : undefined)
    : secureSkillVideoUrl(data) || String(data.download_url || secureSkillGet(data, "data.download_url") || "");
  const error = typeof data.error === "string"
    ? data.error
    : (data.error as Record<string, unknown> | undefined)?.message || data.message;
  if (status === "success" && !videoUrl) return { taskId, status: "processing", progress: null };
  return {
    taskId,
    status,
    videoUrl: videoUrl || undefined,
    error: status === "failed" ? String(error || "Wan3 video generation failed") : undefined,
    progress: extractVideoTaskProgress(data),
  };
}

export function autoDetectProtocol(apiEndpoint: string, modelName?: string): string {
  const url = apiEndpoint.toLowerCase();
  const model = (modelName || "").toLowerCase();

  if (url.includes("autodl.art") && (url.includes("comfyui") || model.includes("minimax_h3") || model.includes("minimax-h3"))) {
    return AUTODL_COMFYUI_WORKFLOW_PROTOCOL;
  }
  if (jimengTier(apiEndpoint, modelName)) return "newapi_video";
  if (url.includes("pro.nat6.net")) return "suanlicheng_video";
  if (detectDoubaoSeedanceEndpoint(apiEndpoint, model)) return "secure_skill_doubao_seedance";
  try { if (new URL(apiEndpoint).hostname === "token.secure-skill.com" && model === "seedance-2.5") return "secure_skill_seedance_video"; } catch {}
  try { if (new URL(apiEndpoint).hostname === "token.secure-skill.com" && model === "kling-video-v4") return "secure_skill_kling_video"; } catch {}

  if ((url.includes("token.secure-skill.com") || url.includes("secure-skill")) && /^(omni|omni_video_edit|veo_3_1)/i.test(model)) {
    return "secure_skill_flow_jobs";
  }
  if ((url.includes("token.secure-skill.com") || url.includes("secure-skill")) && model.includes("grok-imagine-video")) {
    return "secure_skill_grok_video";
  }
  if ((url.includes("token.secure-skill.com") || url.includes("secure-skill")) && /^wan3(?:\.0)?(?:-video)?/i.test(model)) {
    return "secure_skill_wan3_video";
  }
  if (url.includes("token.secure-skill.com") || url.includes("secure-skill")) {
    return "secure_skill_video";
  }

  // 可灵官方协议（/kling/v1/videos/text2video）
  if (url.includes("/kling/")) return "kling_official";

  // 蓝猫平台专属通道（aijisu.cn / jinjieus.com / 蓝猫IP直连）
  if (url.includes("aijisu") || url.includes("jinjieus") || url.includes("113.31.180.249")) return "lanmao_video";

  // 代理平台特征（云雾AI、向量引擎等）
  if (url.includes("yunwu") || url.includes("vectorengine")) {
    // 根据模型名判断具体协议
    if (model.includes("kling")) return "kling_official";
    if (model.includes("grok-video") || model.includes("grok_video")) return "yunwu_video";
    if (model.includes("grok")) return "grok_video";
    if (model.includes("veo")) return "unified_video";
    return "unified_video";
  }

  // OpenClaw / NewAPI 中转站（POST /v1/videos 格式）
  if (url.includes("openclaw") || url.includes("newapi")) return "newapi_video";

  // 高瑞视频专属通道（gaorui.cc）
  if (url.includes("gaorui")) return "gaorui_video";

  // 硅基流动
  if (url.includes("siliconflow") && url.includes("kling")) return "siliconflow_kling";
  if (url.includes("siliconflow") && url.includes("vidu")) return "siliconflow_vidu";

  // Runway
  if (url.includes("runway") || url.includes("runwayml")) return "runway";

  // Replicate
  if (url.includes("replicate")) return "replicate";

  // 默认 OpenAI 兼容
  return "openai_compatible";
}

// ─── 通用 OpenAPI 视频协议适配器（数据驱动，配置即生效） ───────────

/** 从嵌套对象中按点分隔路径提取值，如 "metadata.video_url" */
function extractByPath(obj: Record<string, unknown>, path: string): unknown {
  if (!path || !obj) return undefined;
  const keys = path.split(".");
  let current: unknown = obj;
  for (const key of keys) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/** 根据 api_protocol_config 构建提交请求 */
async function generateOpenApiVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const proto = config.api_protocol_config || {};
  const durationField = proto.duration_field || "duration";
  const imageField = proto.image_field || "image";
  const sizeField = proto.size_field || "size";

  // 构建提交URL
  // submit_path 是完整路径（如 /v1/videos），需要智能拼接：
  // - 如果 api_endpoint 已包含 submit_path → 直接用
  // - 如果 api_endpoint 的路径是 submit_path 的前缀（如 /v1 是 /v1/videos 的前缀）→ 追加剩余部分
  // - 否则 → 完整拼接
  const submitPath = proto.submit_path || "/v1/videos";
  let submitUrl: string;
  {
    const base = config.api_endpoint.replace(/\/+$/, "");
    if (base.endsWith(submitPath)) {
      submitUrl = base;
    } else if (submitPath.startsWith("/") && base.length > 0) {
      // 检查 base 的路径是否是 submitPath 的前缀
      try {
        const baseUrl = new URL(base);
        const basePath = baseUrl.pathname.replace(/\/+$/, "");
        const subPath = submitPath.replace(/\/+$/, "");
        if (subPath.startsWith(basePath) && basePath.length > 0 && subPath.length > basePath.length) {
          // base 是前缀，追加剩余部分
          const remaining = subPath.slice(basePath.length);
          submitUrl = `${baseUrl.origin}${basePath}${remaining}`;
        } else {
          // 完整拼接
          submitUrl = base + (submitPath.startsWith("/") ? submitPath : "/" + submitPath);
        }
      } catch {
        submitUrl = base + (submitPath.startsWith("/") ? submitPath : "/" + submitPath);
      }
    } else {
      submitUrl = base + (submitPath.startsWith("/") ? submitPath : "/" + submitPath);
    }
  }

  // 解析分辨率
  const sizeMap: Record<string, string> = {
    "16:9": "1280x720",
    "9:16": "720x1280",
    "1:1": "720x720",
    "4:3": "960x720",
    "3:4": "720x960",
  };
  const aspectRatio = params.aspectRatio || "16:9";
  const size = params.resolution || sizeMap[aspectRatio] || "1280x720";

  // 构建请求体
  const body: Record<string, unknown> = {
    model: config.model_name,
    prompt: params.prompt,
    [sizeField]: size,
    [durationField]: params.duration || config.duration_seconds || 10,
  };

  // 参考图（仅当模型支持且有图时添加）
  if (params.imageUrl && config.supports_image_input) {
    if (proto.image_field_type === "array") {
      body[imageField] = [params.imageUrl];
    } else {
      body[imageField] = params.imageUrl;
    }
  } else if (proto.image_field_type === "array") {
    // 数组类型且无图片时，发送空数组（部分平台要求）
    body[imageField] = [];
  }
  // 尾帧图
  if (params.lastFrameUrl && config.supports_image_input) {
    if (proto.image_field_type === "array" && body[imageField]) {
      // 数组模式：追加到已有数组
      (body[imageField] as string[]).push(params.lastFrameUrl);
    } else {
      body["last_frame_image"] = params.lastFrameUrl;
    }
  }
  // 参考风格图
  if (params.referenceImageUrl) {
    body["reference_image"] = params.referenceImageUrl;
  }

  // 宽高比字段（部分平台需要单独传 aspect_ratio）
  if (proto.aspect_ratio_field) {
    body[proto.aspect_ratio_field] = params.aspectRatio || "16:9";
  }

  const resp = await fetch(submitUrl, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000), // 3分钟超时
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`API ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = await resp.json() as Record<string, unknown>;

  // 检查上游错误（HTTP 200也可能包含错误）
  const errMsg = (data.error as Record<string, unknown>)?.message
    || (data.error as Record<string, unknown>)?.msg
    || (typeof data.error === "string" ? data.error : "");
  if (errMsg) {
    return { taskId: "", status: "failed", error: `上游错误: ${String(errMsg).slice(0, 200)}` };
  }

  // 提取任务ID
  const taskIdPath = proto.task_id_path || "id";
  const taskId = String(extractByPath(data, taskIdPath) || "");

  // 提取状态并映射：先查 status_mapping 配置，再归一化
  const statusPath = proto.status_path || "status";
  const rawStatus = String(extractByPath(data, statusPath) || "processing");
  const statusMapping = proto.status_mapping || {};
  const mappedStatus = statusMapping[rawStatus] || rawStatus;
  const normalizedStatus = normalizeVideoStatus(mappedStatus);

  // 提取进度：优先用配置路径，未配置时尝试顶层 progress 字段
  let genProgress: number | null = null;
  if (proto.progress_path) {
    genProgress = Number(extractByPath(data, proto.progress_path)) || null;
  } else if (typeof data.progress === "number" && data.progress > 0) {
    genProgress = data.progress;
  }

  return {
    taskId,
    status: normalizedStatus,
    videoUrl: normalizedStatus === "success" ? String(extractByPath(data, proto.video_url_path || "video_url") || "") : undefined,
    progress: genProgress,
  };
}

/** 根据 api_protocol_config 轮询任务状态 */
async function pollOpenApiVideo(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const proto = config.api_protocol_config || {};
  const pollStyle = proto.poll_style || "path";

  // 构建轮询URL
  let pollUrl: string;
  if (pollStyle === "query") {
    // 查询参数风格：GET {origin}{poll_path}?{param}={taskId}
    const paramName = proto.poll_param_name || "id";
    const pollPath = proto.poll_path || "/v1/video/query";
    const base = config.api_endpoint.replace(/\/+$/, "");
    let origin: string;
    try {
      origin = new URL(base).origin;
    } catch {
      origin = base;
    }
    pollUrl = `${origin}${pollPath.startsWith("/") ? pollPath : "/" + pollPath}?${paramName}=${encodeURIComponent(taskId)}`;
  } else {
    // 路径参数风格：GET {origin}{poll_path}/{taskId}（原有逻辑）
    const pollPath = proto.poll_path || "/v1/videos/{id}";
    const pollPathWithId = pollPath.replace("{id}", taskId);
    const base = config.api_endpoint.replace(/\/+$/, "");
    try {
      const baseUrl = new URL(base);
      const basePath = baseUrl.pathname.replace(/\/+$/, "");
      const fullPath = pollPathWithId.replace(/\/+$/, "");
      let effectivePath: string;
      if (fullPath.startsWith(basePath) && basePath.length > 0) {
        effectivePath = fullPath; // fullPath 已包含 basePath 前缀
      } else {
        effectivePath = basePath + (fullPath.startsWith("/") ? fullPath : "/" + fullPath);
      }
      pollUrl = `${baseUrl.origin}${effectivePath}`;
    } catch {
      pollUrl = base + (pollPathWithId.startsWith("/") ? pollPathWithId : "/" + pollPathWithId);
    }
  }

  const resp = await fetch(pollUrl, {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
    },
    signal: AbortSignal.timeout(30_000),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    // 5xx 服务端临时故障 → 返回 processing 让前端继续轮询，不判死
    if (resp.status >= 500) {
      return { taskId, status: "processing", progress: null };
    }
    throw new Error(`轮询 API ${resp.status}: ${errText.slice(0, 300)}`);
  }

  const data = await resp.json() as Record<string, unknown>;

  // 提取状态
  const statusPath = proto.status_path || "status";
  const rawStatus = String(extractByPath(data, statusPath) || "processing");
  const statusMapping = proto.status_mapping || {};
  const mappedStatus = statusMapping[rawStatus] || rawStatus;
  const normalizedStatus = normalizeVideoStatus(mappedStatus);

  // 提取视频URL
  const videoUrlPath = proto.video_url_path || "video_url";
  const videoUrl = normalizedStatus === "success" ? String(extractByPath(data, videoUrlPath) || "") : undefined;

  // 提取进度：优先用配置路径，未配置时尝试顶层 progress 字段
  const progressPath = proto.progress_path;
  let progress: number | null = null;
  if (progressPath) {
    progress = Number(extractByPath(data, progressPath)) || null;
  } else if (typeof data.progress === "number" && data.progress > 0) {
    progress = data.progress;
  }

  return {
    taskId,
    status: normalizedStatus,
    videoUrl,
    progress,
    terminalState: isProviderCancellationStatus(rawStatus) || isProviderCancellationStatus(mappedStatus)
      ? "cancelled"
      : undefined,
  };
}

// ─── AutoDL 托管 ComfyUI · MiniMax H3 ─────────────────────────────

const AUTODL_H3_WORKFLOW_ID = "minimax_h3_image_audio_to_video_v2";

function autoDLApiBase(endpoint: string): string {
  const fallback = "https://www.autodl.art/api/v1";
  const input = String(endpoint || fallback).trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(input);
    const marker = "/api/v1";
    const markerIndex = parsed.pathname.indexOf(marker);
    const path = markerIndex >= 0 ? parsed.pathname.slice(0, markerIndex + marker.length) : marker;
    return `${parsed.origin}${path}`.replace(/\/+$/, "");
  } catch {
    return fallback;
  }
}

function autoDLWorkflowId(config: VideoModelConfig): string {
  return String(config.api_protocol_config?.workflow_id || config.model_name || AUTODL_H3_WORKFLOW_ID).trim();
}

function autoDLResolution(params: VideoGenerateParams): string {
  const rawTier = String(params.resolutionTier || params.resolution || "768p").toLowerCase();
  const tier = rawTier.includes("1080") ? "1080p" : rawTier.includes("480") ? "480p" : "768p";
  const orientation = params.aspectRatio === "9:16" || params.aspectRatio === "3:4" ? "竖" : "横";
  return `${tier}${orientation}`;
}

function uniquePublicUrls(values: Array<string | undefined>, limit: number): string[] {
  return [...new Set(values
    .map((value) => String(value || "").trim())
    .filter((value) => /^https?:\/\//iu.test(value)))]
    .slice(0, limit);
}

function autoDLError(data: Record<string, unknown>, fallback: string): string {
  const error = data.error;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object") {
    const message = (error as Record<string, unknown>).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  const message = data.message ?? data.msg;
  return typeof message === "string" && message.trim() ? message : fallback;
}

/**
 * AutoDL H3 的 Authorization 头必须直接放 ComfyUI 分组 Token，不能添加 Bearer。
 * 提交仅发生在用户明确点击生成时；后台“测试”使用独立的只读探针。
 */
async function generateAutoDLComfyH3(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  if (params.sourceVideoUrl) {
    return {
      taskId: "",
      status: "failed",
      error: "AutoDL H3 多图多音频工作流不接收源视频；请改用参考图/参考音频，或选择真正的视频编辑模型。",
    };
  }

  const workflowId = autoDLWorkflowId(config);
  const submitUrl = `${autoDLApiBase(config.api_endpoint)}/comfyui/comfyui_workflow/${encodeURIComponent(workflowId)}`;
  const maxImages = Math.max(1, Math.min(9, Number(config.api_protocol_config?.max_reference_images) || 9));
  const maxAudios = Math.max(0, Math.min(3, Number(config.api_protocol_config?.max_reference_audios) || 3));
  const imageUrls = uniquePublicUrls([
    params.imageUrl,
    params.lastFrameUrl,
    params.referenceImageUrl,
    ...(params.imageUrls || []),
  ], maxImages);
  const audioUrls = uniquePublicUrls([
    ...(params.audioUrls || []),
    params.audioUrl,
  ], maxAudios);

  const body: Record<string, unknown> = {
    prompt: params.prompt,
    duration: exactNativeIntegerDuration(config, params),
    resolution: autoDLResolution(params),
  };
  imageUrls.forEach((url, index) => { body[`ref_image_${index}`] = url; });
  audioUrls.forEach((url, index) => { body[`ref_audio_${index}`] = url; });

  const providerRequestKey = secureSkillProviderRequestKey(params);
  const acknowledgement = await videoSubmitOnce(submitUrl, {
    method: "POST",
    headers: {
      Authorization: config.api_key,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...secureSkillIdempotencyHeaders(providerRequestKey),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  if (!acknowledgement) {
    return videoSubmissionUnknown(secureSkillSubmissionReceipt(submitUrl, providerRequestKey));
  }
  const { resp, data } = acknowledgement;
  const submissionReceipt = secureSkillSubmissionReceipt(submitUrl, providerRequestKey, acknowledgement);
  if (resp.status >= 500) return videoSubmissionUnknown(submissionReceipt);
  if (!resp.ok || (data.code && String(data.code).toLowerCase() !== "success")) {
    return videoSubmissionWithoutTask(resp, data, "AutoDL H3 提交", submissionReceipt);
  }

  const taskData = data.data && typeof data.data === "object"
    ? data.data as Record<string, unknown>
    : data;
  const taskId = videoSubmissionTaskId(taskData.task_id, taskData.id);
  if (!taskId) {
    return videoSubmissionUnknown(submissionReceipt);
  }
  return {
    taskId,
    status: normalizeVideoStatus(String(taskData.status || "QUEUED")),
    submissionReceipt,
  };
}

async function pollAutoDLComfyH3(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  const pollUrl = `${autoDLApiBase(config.api_endpoint)}/comfyui/comfyui_workflow/result/${encodeURIComponent(taskId)}`;
  const resp = await fetch(pollUrl, {
    method: "GET",
    headers: { Authorization: config.api_key, Accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  const data = await safeParseJson(resp);
  if (resp.status >= 500) return { taskId, status: "processing", progress: null };
  if (!resp.ok || (data.code && String(data.code).toLowerCase() !== "success")) {
    return {
      taskId,
      status: "failed",
      error: `AutoDL H3 查询失败 (${resp.status}): ${autoDLError(data, "接口未返回可识别错误")}`,
    };
  }

  const taskData = data.data && typeof data.data === "object"
    ? data.data as Record<string, unknown>
    : data;
  const status = normalizeVideoStatus(String(taskData.status || "RUNNING"));
  const results = Array.isArray(taskData.results) ? taskData.results : [];
  const videoResult = results.find((item) => item && typeof item === "object" && (
    String((item as Record<string, unknown>).type || "").toLowerCase() === "video"
    || typeof (item as Record<string, unknown>).url === "string"
  )) as Record<string, unknown> | undefined;
  const videoUrl = typeof videoResult?.url === "string" ? videoResult.url : "";
  const errorMessage = autoDLError(taskData, status === "failed" ? "AutoDL H3 任务生成失败" : "");

  return {
    taskId,
    status,
    videoUrl: status === "success" ? videoUrl || undefined : undefined,
    error: status === "failed" ? errorMessage : undefined,
    progress: typeof taskData.progress === "number" ? taskData.progress : null,
  };
}

// ─── 统一入口 ──────────────────────────────────────

// DashScope Wan digital-human video (wan2.2-s2v).
function dashscopeTaskUrl(apiEndpoint: string, taskId: string) {
  const endpoint = new URL(apiEndpoint);
  return `${endpoint.origin}/api/v1/tasks/${encodeURIComponent(taskId)}`;
}

function dashscopeError(data: Record<string, unknown>, fallback: string) {
  const output = data.output && typeof data.output === "object" && !Array.isArray(data.output)
    ? data.output as Record<string, unknown>
    : {};
  const message = safeStr(data.message)
    || safeStr(output.message)
    || '';
  const code = safeStr(data.code) || safeStr(output.code);
  return code && message ? `${code}: ${message}` : code || message || fallback;
}

async function generateDashscopeWanS2v(
  config: VideoModelConfig,
  params: VideoGenerateParams,
): Promise<VideoTaskResult> {
  const imageUrl = params.imageUrl || params.referenceImageUrl || params.imageUrls?.find(Boolean);
  if (!imageUrl) {
    return { taskId: "", status: "failed", error: "数字人视频必须提供人物图片" };
  }
  // The current API accepts both the single audio_url field and the historical
  // reference_audio_urls array. Always preserve the first usable audio input.
  const audioUrl = params.audioUrl || params.audioUrls?.find(Boolean);
  if (!audioUrl) {
    return { taskId: "", status: "failed", error: "数字人视频必须提供 4-15 秒人声音频" };
  }

  const detectorResponse = await fetch(new URL('/api/v1/services/aigc/image2video/face-detect', config.api_endpoint), {
    method: 'POST', headers: { Authorization: 'Bearer ' + config.api_key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'wan2.2-s2v-detect', input: { image_url: imageUrl } }), signal: AbortSignal.timeout(30_000),
  });
  const detector = await safeParseJson(detectorResponse);
  const detectedOutput = detector.output as Record<string, unknown> | undefined;
  if (!detectorResponse.ok || detectedOutput?.check_pass !== true) {
    return { taskId: '', status: 'failed', error: '人物照片检测未通过：' + dashscopeError(detector, '请上传清晰的正面人物照片') };
  }

  const resolution = String(params.resolutionTier || params.resolution || "480p").toLowerCase() === "720p"
    ? "720P"
    : "480P";
  let resp: Response;
  try {
    resp = await fetch(config.api_endpoint, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${config.api_key}`,
        "Content-Type": "application/json",
        "Accept": "application/json",
        "X-DashScope-Async": "enable",
      },
      body: JSON.stringify({
        model: config.model_name || "wan2.2-s2v",
        input: {
          image_url: imageUrl,
          audio_url: audioUrl,
        },
        parameters: {
          style: "speech",
          resolution,
        },
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    // A transport error after POST dispatch cannot prove that no paid task exists.
    return videoSubmissionUnknown();
  }
  const data = await safeParseJson(resp);
  if (resp.status >= 500) return videoSubmissionUnknown();
  if (!resp.ok) {
    return {
      taskId: "",
      status: "failed",
      error: `DashScope 提交失败 (${resp.status}): ${dashscopeError(data, "上游未返回错误信息").slice(0, 200)}`,
    };
  }
  const output = data.output && typeof data.output === "object" && !Array.isArray(data.output)
    ? data.output as Record<string, unknown>
    : {};
  const taskId = safeStr(output.task_id) || safeStr(data.task_id);
  if (!taskId) return videoSubmissionUnknown();
  return { taskId, status: "queued", progress: 0 };
}

async function pollDashscopeWanS2v(
  config: VideoModelConfig,
  taskId: string,
): Promise<VideoTaskResult> {
  const resp = await fetch(dashscopeTaskUrl(config.api_endpoint, taskId), {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${config.api_key}`,
      "Accept": "application/json",
    },
    signal: AbortSignal.timeout(30_000),
  });
  const data = await safeParseJson(resp);
  if (resp.status >= 500) {
    return { taskId, status: "processing", progress: null };
  }
  if (!resp.ok) {
    return {
      taskId,
      status: "processing",
      error: `DashScope 查询暂时中断 (${resp.status}): ${dashscopeError(data, "上游未返回错误信息").slice(0, 200)}`,
    };
  }

  const output = data.output && typeof data.output === "object" && !Array.isArray(data.output)
    ? data.output as Record<string, unknown>
    : {};
  const status = safeStr(output.task_status, safeStr(data.task_status)).toUpperCase();
  if (status === "SUCCEEDED") {
    const results = output.results && typeof output.results === "object" && !Array.isArray(output.results)
      ? output.results as Record<string, unknown>
      : {};
    const videoUrl = safeStr(results.video_url) || safeStr(output.video_url);
    if (!videoUrl) {
      return { taskId, status: "failed", error: "DashScope 任务成功但未返回视频 URL" };
    }
    // DashScope sometimes returns signed OSS links with an HTTP scheme.
    // Preserve the signed path/query byte for byte and only upgrade its OSS buckets.
    const dashscopeOssResultUrl =
      new URL(config.api_endpoint).origin === "https://dashscope.aliyuncs.com" &&
      /^http:\/\/[a-z0-9-]+\.oss-cn-[a-z0-9-]+\.aliyuncs\.com\//i.test(videoUrl)
        ? videoUrl.replace(/^http:/i, "https:")
        : videoUrl;
    return { taskId, status: "success", videoUrl: dashscopeOssResultUrl, progress: 100 };
  }
  if (status === "CANCELED" || status === "CANCELLED") {
    return {
      taskId,
      status: "failed",
      terminalState: "cancelled",
      error: dashscopeError(data, "DashScope 已终止视频生成任务"),
    };
  }
  if (status === "FAILED") {
    return { taskId, status: "failed", error: dashscopeError(data, "DashScope 数字人视频生成失败") };
  }
  return {
    taskId,
    status: status === "PENDING" ? "queued" : "processing",
    progress: null,
  };
}

/** The submission handlers are also the public catalog's protocol authority. */
function toApisResult(config: VideoModelConfig, taskId: string, data: Record<string, unknown>): VideoTaskResult {
  const status = String(data.status || '');
  if (!taskId || !config.model_name || data.id !== taskId || data.model !== config.model_name) {
    return { taskId, status: 'processing', error: 'VIDEO_PROVIDER_POLL_UNCONFIRMED' };
  }
  if (status === 'failed' || status === 'cancelled') {
    // A contradictory result is not evidence of a failure. Keep the original order open.
    if (extractByPath(data, 'result.data.0.url')) return { taskId, status: 'processing', error: 'VIDEO_PROVIDER_POLL_UNCONFIRMED' };
    return { taskId, status: 'failed', error: status === 'failed' ? toApisTerminalFailureCode(data.error) : 'VIDEO_PROVIDER_FAILED' };
  }
  if (status === 'completed') {
    const url = extractByPath(data, 'result.data.0.url');
    if (typeof url === 'string' && url.startsWith('https://')) return { taskId, status: 'success', videoUrl: url, usage: parseVideoTokenUsage(data) };
  }
  return { taskId, status: status === 'queued' ? 'queued' : 'processing', progress: extractVideoTaskProgress(data) };
}

async function generateToApisVideo(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  const key = secureSkillProviderRequestKey(params);
  const body = toApisVideoBody(config, params, key);
  const response = await videoSubmitOnce(config.api_endpoint, {
    method: 'POST', redirect: 'error', headers: {Authorization: 'Bearer ' + config.api_key, 'Content-Type': 'application/json'},
    body: JSON.stringify(body), signal: AbortSignal.timeout(45_000),
  });
  const receipt = secureSkillSubmissionReceipt(config.api_endpoint, key, response || undefined);
  if (!response) return videoSubmissionUnknown(receipt);
  const id = videoSubmissionTaskId(response.data.id);
  if (!response.resp.ok || !id) return videoSubmissionWithoutTask(response.resp, response.data, 'ToAPIs', receipt);
  return { ...toApisResult(config, id, response.data), submissionReceipt: receipt };
}

async function pollToApisVideo(config: VideoModelConfig, taskId: string): Promise<VideoTaskResult> {
  if (!isToApisVideoEndpoint(config.api_endpoint)) throw Error('ToAPIs 查询地址与配置不符');
  const response = await fetch(config.api_endpoint + '/' + encodeURIComponent(taskId), {
    redirect: 'error', headers: {Authorization: 'Bearer ' + config.api_key}, signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel().catch(() => undefined);
    throw Object.assign(new Error(`ToAPIs 状态查询 HTTP ${response.status}`), { videoProviderQueryHttpStatus: response.status });
  }
  if (!response.ok) return unavailableVideoQuery(taskId, response.status);
  return toApisResult(config, taskId, await safeParseJson(response));
}

const VIDEO_PROTOCOL_SUBMITTERS: Record<string, (config: VideoModelConfig, params: VideoGenerateParams) => Promise<VideoTaskResult>> = {
  toapis_video: generateToApisVideo,
  siliconflow_kling: generateSiliconFlowKling,
  siliconflow_vidu: generateSiliconFlowVidu,
  runway: generateRunway,
  replicate: generateReplicate,
  unified_video: generateUnifiedVideo,
  grok_video: generateGrokVideo,
  kling: generateKling,
  kling_official: generateKlingOfficial,
  yunwu_video: generateYunwuVideo,
  secure_skill_seedance_video: generateSecureSkillSeedance,
  secure_skill_kling_video: generateSecureSkillKlingVideo,
  secure_skill_doubao_seedance: generateSecureSkillDoubaoSeedance,
  secure_skill_grok_video: generateSecureSkillGrokVideo,
  secure_skill_video: generateSecureSkillVideo,
  secure_skill_enterprise_video: generateSecureSkillEnterpriseVideo,
  secure_skill_flow_jobs: generateSecureSkillFlowJob,
  secure_skill_wan3_video: generateSecureSkillWan3Video,
  suanlicheng_video: generateSuanlichengVideo,
  gaorui_video: generateGaoruiVideo,
  newapi_video: generateNewApiVideo,
  lanmao_video: generateLanmaoVideo,
  autodl_comfyui_h3: generateAutoDLComfyH3,
  [AUTODL_COMFYUI_WORKFLOW_PROTOCOL]: generateAutodlComfyuiWorkflow,
  autodl_h3_selfhost: generateAutodlH3SelfhostVideo,
  volcengine_digital_human: submitVolcDigitalHuman,
  dashscope_video_retalk: submitVideoRetalk,
  dashscope_wan_s2v: generateDashscopeWanS2v,
  openapi_video: generateOpenApiVideo,
  openai_compatible: generateOpenAICompatible,
};

export function isRegisteredVideoProtocol(value: unknown): boolean {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(VIDEO_PROTOCOL_SUBMITTERS, value);
}

/** 提交视频生成任务 */
export async function submitVideoTask(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  return withVideoProviderRequestAudit(params.onProviderRequest, () => submitVideoTaskWithProtocol(config, params));
}

async function submitVideoTaskWithProtocol(config: VideoModelConfig, params: VideoGenerateParams): Promise<VideoTaskResult> {
  assertVideoParameterContract(config, params);
  let normalizedParams = params;

  // 全协议统一兜底：
  // 当用户只上传“参考图”而没有上传“首帧”时，如果该模型支持图片输入，
  // 则把参考图提升为真正的图片输入，避免部分协议忽略 referenceImageUrl 导致上游实际拿不到图。
  if (config.protocol_type !== "secure_skill_seedance_video" && config.protocol_type !== "toapis_video"
    && config.protocol_type !== "secure_skill_doubao_seedance" && !isSecureSkillWan3Dashscope(config) && !isSecureSkillH3Reference(config)
    && !isGaoruiMuse(config)
    && !(config.protocol_type === "gaorui_video" && (isGaoruiSeedanceNativeModel(config.model_name) || isGaoruiH3NativeModel(config.model_name) || isGaoruiGrokNativeModel(config.model_name)))
    && !normalizedParams.imageUrl && normalizedParams.referenceImageUrl && config.supports_image_input) {
    normalizedParams = {
      ...normalizedParams,
      imageUrl: normalizedParams.referenceImageUrl,
    };
  }

  if (!isRegisteredVideoProtocol(config.protocol_type)) {
    throw new Error(`VIDEO_PROTOCOL_UNSUPPORTED:${String(config.protocol_type || "missing")}`);
  }
  return VIDEO_PROTOCOL_SUBMITTERS[config.protocol_type](config, normalizedParams);
}

/**
 * 轮询视频生成结果。
 *
 * 协议族各自的轮询实现只负责“取回上游当前状态”。上游把“任务不存在 / 已过期”
 * 放在错误体里返回时，若原样当作 processing，平台会无限轮询、用户端永远转圈。
 * 这里在统一出口做一次终止态归一，覆盖全部 29 个协议族：
 * 命中过期/不存在特征的结果直接落到 failed，交由错误分类输出可操作文案。
 */
const TERMINAL_EXPIRED_PROVIDER_PATTERN = /(?:task|job|任务|作业)[^。]{0,12}(?:not[_\s-]?found|不存在|过期|已失效)|(?:not[_\s-]?found|expired|gone|unknown[_\s-]?task)/iu;

export async function pollVideoTask(config: VideoModelConfig, taskId: string, contentUrl?: string): Promise<VideoTaskResult> {
  if (config.api_protocol_config?.adapter_contract === SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT && !isSecureSkillWan3Dashscope(config))
    throw Error("WAN3_DASHSCOPE_CONTRACT_MISMATCH");
  if (config.api_protocol_config?.adapter_contract === SECURE_SKILL_H3_REFERENCE_CONTRACT && !isSecureSkillH3Reference(config))
    throw Error("H3_REFERENCE_CONTRACT_MISMATCH");
  const result = await pollVideoTaskWithProtocol(config, taskId, contentUrl);
  if (result.status !== "processing" && result.status !== "queued") return result;
  const diagnostic = String(result.error || "");
  if (diagnostic && TERMINAL_EXPIRED_PROVIDER_PATTERN.test(diagnostic)) {
    return { ...result, status: "failed", progress: null };
  }
  return result;
}

async function pollVideoTaskWithProtocol(config: VideoModelConfig, taskId: string, contentUrl?: string): Promise<VideoTaskResult> {
  switch (config.protocol_type) {
    case "toapis_video":
      return pollToApisVideo(config, taskId);
    case "siliconflow_kling":
      return pollSiliconFlowKling(config, taskId);
    case "siliconflow_vidu":
      return pollSiliconFlowVidu(config, taskId);
    case "runway":
      return pollRunway(config, taskId);
    case "replicate":
      return pollReplicate(config, taskId);
    case "unified_video":
      return pollUnifiedVideo(config, taskId, contentUrl);
    case "grok_video":
      return pollGrokVideo(config, taskId, contentUrl);
    case "kling":
      return pollKling(config, taskId);
    case "kling_official":
      return pollKlingOfficial(config, taskId);
    case "yunwu_video":
      return pollYunwuVideo(config, taskId);
    case "secure_skill_seedance_video":
    case "secure_skill_kling_video":
    case "secure_skill_grok_video":
    case "secure_skill_video":
      return pollSecureSkillGrokVideo(config, taskId);
    case "secure_skill_enterprise_video":
      return pollSecureSkillGrokVideo(config, taskId);
    case "secure_skill_doubao_seedance":
      return pollSecureSkillDoubaoSeedance(config, taskId);
    case "secure_skill_flow_jobs":
      return pollSecureSkillFlowJob(config, taskId);
    case "secure_skill_wan3_video":
      return pollSecureSkillWan3Video(config, taskId);
    case "suanlicheng_video":
      return pollSuanlichengVideo(config, taskId);
    case "gaorui_video":
      return pollGaoruiVideo(config, taskId);
    case "newapi_video":
      return pollNewApiVideo(config, taskId);
    case "lanmao_video":
      return pollLanmaoVideo(config, taskId);
    case "autodl_comfyui_h3":
      return pollAutoDLComfyH3(config, taskId);
    case AUTODL_COMFYUI_WORKFLOW_PROTOCOL:
      return pollAutodlComfyuiWorkflow(config, taskId);
    case "autodl_h3_selfhost":
      return pollAutodlH3SelfhostVideo(config, taskId);
    case "volcengine_digital_human":
      return pollVolcDigitalHuman(config, taskId);
    case "dashscope_video_retalk":
    case "dashscope_wan_s2v":
      return pollDashscopeWanS2v(config, taskId);
    // ── 以下协议走通用适配器（数据驱动，配置即生效） ──
    case "openapi_video":
      return pollOpenApiVideo(config, taskId);
    case "openai_compatible":
      return pollOpenAICompatible(config, taskId);
    default:
      throw new Error(`VIDEO_PROTOCOL_UNSUPPORTED:${String(config.protocol_type || "missing")}`);
  }
}
