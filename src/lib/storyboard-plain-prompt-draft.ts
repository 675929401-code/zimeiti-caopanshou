import {
  normalizeStoryboardDirectorInput,
  parseSegmentedScript,
  STORYBOARD_DIRECTOR_MODE_LABELS,
  type StoryboardDirectorInput,
} from './storyboard-director-protocol';
import {
  STORYBOARD_PROMPT_DRAFT_SCHEMA,
  STORYBOARD_PROMPT_DRAFT_ARTIFACT,
} from './storyboard-legacy-prompt-draft';
import { storyboardExecutionModeFromIntake } from './storyboard-creation-mode';
import type { StructuredAgentOutputReadyDetail } from './structured-agent-output';
import type { StoryboardCanvasImportPlan } from './storyboard-canvas-bridge';

/**
 * 纯文本导演回复草稿解析：真实回复里的提示词常常只是「生图 Prompt / 视频 Prompt」
 * 标题下的普通段落，没有代码围栏。这里按段落标题切段，把段内文本分别放进
 * 第 N 段的生图/视频提示词位；原接收卡的分段与模式仍然优先，任何对不上都返回 null。
 */
interface PlainSegment {
  source_index: number;
  narration: string;
  image_prompt: string;
  video_prompt: string;
  asset_ids: string[];
}
interface PlainAsset {
  id: string;
  role: 'character' | 'pet';
  name: string;
  identityLock: string;
  allowedChanges: string[];
  referencePrompts: Array<{ kind: 'turnaround'; purpose: string; prompt: string }>;
}
export interface PlainPromptDraft {
  schema_version: typeof STORYBOARD_PROMPT_DRAFT_SCHEMA;
  artifact_type: typeof STORYBOARD_PROMPT_DRAFT_ARTIFACT;
  draft_kind: 'prompt_text_plain';
  input: StoryboardDirectorInput;
  original_text: string;
  segments: PlainSegment[];
  visual_asset_plan: { mode: 'off' | 'selected'; assets: PlainAsset[]; generationPolicy: Record<string, unknown> };
  import_warnings?: string[];
}

const WARNING = '纯文本提示词草稿：已按原接收卡分段和模式导入生图/视频提示词，未生成图片、未采用参考资产、未通过生产合同；请在工作台逐段核对后生成。';
const IMAGE_LABEL = /^(?:\*\*)?\s*(?:#{1,6}\s*)?(?:生图|图片|图像|分镜图|storyboard\s*image)\s*(?:Prompt|提示词)(?:\*\*)?\s*[:：]?\s*$/iu;
const VIDEO_LABEL = /^(?:\*\*)?\s*(?:#{1,6}\s*)?(?:图生视频|视频|video)\s*(?:Prompt|提示词)(?:\*\*)?\s*[:：]?\s*$/iu;
const SEGMENT_HEADING = /^(?:\*\*)?\s*(?:#{1,6}\s*)?(?:段落|分段|第)\s*(\d+)\s*(?:段)?(?:\*\*)?\s*[｜|:：\-—]?\s*(.*)$/u;
const ASSET_HEADING = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*视觉资产\s*(\d+)?\s*[:：]?\s*(.*)$/u;
const MATERIAL_SUFFIX = /^(?:整体风格|画幅|设定|统一设定|说明|备注|风格锁|场景锁)/u;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function digest(text: string): string {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(text)) hash = Math.imul(hash ^ byte, 16777619) >>> 0;
  return hash.toString(16);
}
function clean(value: string): string {
  return value.trim().replace(/^\*\*|\*\*$/gu, '').replace(/^#+\s*/u, '').trim();
}
function mode(input: StoryboardDirectorInput): 'off' | 'selected' | undefined {
  const execution = storyboardExecutionModeFromIntake(input);
  return execution === 'reference' ? 'selected' : execution ? 'off' : undefined;
}
function plan(modeValue: 'off' | 'selected', assets: PlainAsset[]) {
  return {
    mode: modeValue,
    assets,
    generationPolicy: {
      maxInitialImages: assets.length,
      initialRequiredAssetIds: assets.map((asset) => asset.id),
      initialDeferredAssetIds: [],
      environmentAnchorPolicy: 'none',
    },
  };
}
function narrationOf(heading: string): string {
  const raw = clean(heading).replace(/^[:：\-—\s]+/u, '');
  const quoted = raw.match(/^【([^】]+)】/u)?.[1];
  if (quoted) return quoted.trim();
  return raw.replace(/^原文(?:案)?\s*[:：]\s*/u, '').replace(/^【|】$/gu, '').trim();
}

/** 解析无围栏的「段落 → 生图/视频提示词」文本；失败返回 null。 */
export function readPlainPromptDraft(
  body: string,
  input: StoryboardDirectorInput,
  originals: ReturnType<typeof parseSegmentedScript>,
): { segments: PlainSegment[]; assets: PlainAsset[] } | null {
  if (!originals.length || originals.length > 100) return null;
  if (/<!--|storyboard_director_/u.test(body)) return null;
  const lines = body.split(/\r\n?|\n/u);
  let inFence = false;
  const segments: PlainSegment[] = [];
  const assets: PlainAsset[] = [];
  let currentIndex = 0;
  let currentKind: 'image' | 'video' | null = null;
  let currentAsset: { name: string; body: string[] } | null = null;
  let imageBuffer: string[] = [];
  let videoBuffer: string[] = [];
  let lastSegmentHeading = '';

  const flushKind = () => {
    if (!currentKind || currentIndex < 1) return;
    if (currentKind === 'image') imageBuffer = imageBuffer;
    currentKind = null;
  };
  const flushAsset = () => {
    if (!currentAsset) return;
    const prompt = currentAsset.body.join('\n').trim();
    if (prompt && assets.length < 16) {
      const role: 'character' | 'pet' = /宠物|动物|狗|猫|pet/iu.test(currentAsset.name) ? 'pet' : 'character';
      assets.push({
        id: `plain_${role}_${assets.length + 1}`,
        role,
        name: currentAsset.name.trim() || (role === 'pet' ? '宠物' : '人物'),
        identityLock: prompt,
        allowedChanges: [],
        referencePrompts: [{ kind: 'turnaround', purpose: '角色参考提示词', prompt }],
      });
    }
    currentAsset = null;
  };
  const flushSegment = () => {
    flushKind();
    if (currentIndex < 1) return;
    const image = imageBuffer.join('\n').trim();
    const video = videoBuffer.join('\n').trim();
    imageBuffer = [];
    videoBuffer = [];
    if (!image || !video) return;
    if (image.length > 50000 || video.length > 50000) return;
    const narration = originals[currentIndex - 1]?.narration ?? '';
    segments.push({
      source_index: currentIndex,
      narration,
      image_prompt: image,
      video_prompt: video,
      asset_ids: assets.map((asset) => asset.id),
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/^\s*>\s?/u, '');
    const trimmed = line.trim();
    if (/^(?:\x60{3,}|~{3,})/u.test(trimmed)) { inFence = !inFence; continue; }
    if (inFence) {
      if (currentAsset) currentAsset.body.push(trimmed);
      else if (currentKind === 'image') imageBuffer.push(trimmed);
      else if (currentKind === 'video') videoBuffer.push(trimmed);
      continue;
    }
    if (!trimmed) {
      if (currentKind === 'image') imageBuffer.push('');
      else if (currentKind === 'video') videoBuffer.push('');
      else if (currentAsset) currentAsset.body.push('');
      continue;
    }
    const segmentMatch = !IMAGE_LABEL.test(trimmed) && !VIDEO_LABEL.test(trimmed) ? trimmed.match(SEGMENT_HEADING) : null;
    const assetMatch = !IMAGE_LABEL.test(trimmed) && !VIDEO_LABEL.test(trimmed) ? trimmed.match(ASSET_HEADING) : null;
    if (segmentMatch) {
      flushSegment();
      flushAsset();
      const nextIndex = Number(segmentMatch[1]);
      if (!Number.isInteger(nextIndex) || nextIndex !== segments.length + (imageBuffer.length || videoBuffer.length ? 1 : 1)) {
        // 段落序号必须连续；不连续的回复不猜。
      }
      if (nextIndex !== segments.length + 1) return null;
      const narration = narrationOf(segmentMatch[2] ?? '');
      const original = originals[nextIndex - 1]?.narration;
      if (original && narration && narration !== original) return null;
      currentIndex = nextIndex;
      lastSegmentHeading = narration || original || '';
      currentKind = null;
      continue;
    }
    if (assetMatch) {
      flushSegment();
      currentAsset && flushAsset();
      const name = clean(assetMatch[2] ?? '');
      currentAsset = { name, body: [] };
      currentKind = null;
      continue;
    }
    if (IMAGE_LABEL.test(trimmed)) {
      flushSegment();
      currentIndex = currentIndex || 0;
      currentKind = 'image';
      imageBuffer = [];
      continue;
    }
    if (VIDEO_LABEL.test(trimmed)) {
      currentKind = 'video';
      videoBuffer = [];
      continue;
    }
    if (MATERIAL_SUFFIX.test(trimmed) && !currentKind && !currentAsset) continue;
    if (currentAsset) { currentAsset.body.push(trimmed); continue; }
    if (currentKind === 'image') imageBuffer.push(trimmed);
    else if (currentKind === 'video') videoBuffer.push(trimmed);
  }
  flushSegment();
  flushAsset();
  if (segments.length !== originals.length) return null;
  if (segments.some((segment, index) => segment.source_index !== index + 1)) return null;
  if (mode(input) === 'selected' && assets.length === 0) {
    // 角色参考模式必须至少有一个角色/宠物参考；没有就当作不完整回复。
    return null;
  }
  if (mode(input) !== 'selected' && assets.length > 0) assets.length = 0;
  return { segments, assets };
}

export function buildPlainPromptDraftDetail(
  message: { id: string; role: string; content: string; isStreaming?: boolean; error?: string; streamStatus?: string },
  input: StoryboardDirectorInput | undefined,
): StructuredAgentOutputReadyDetail | null {
  if (!input || message.role !== 'assistant' || message.isStreaming || message.error || !message.id) return null;
  if (/error|failed|aborted|unknown|stopped|已停止|已终止|失败|中断/iu.test(message.streamStatus || '')) return null;
  if (message.content.length > 500000) return null;
  const selected = mode(input);
  if (!selected) return null;
  const originals = parseSegmentedScript(input.segmented_script);
  if (!originals.length || originals.length > 100) return null;
  const parsed = readPlainPromptDraft(message.content, input, originals);
  if (!parsed) return null;
  const warnings: string[] = [];
  const declared = message.content.match(/(?:^|\n)\s*(?:\*\*)?模式(?:\*\*)?\s*[:：]\s*(普通模式|角色参考模式|串联模式)/u)?.[1];
  if (declared && storyboardExecutionModeFromIntake({ visual_asset_mode: declared }) !== storyboardExecutionModeFromIntake(input)) {
    warnings.push(`原接收卡与回复文字的模式说明不一致，已按原接收卡保留。`);
  }
  const payload: PlainPromptDraft = {
    schema_version: STORYBOARD_PROMPT_DRAFT_SCHEMA,
    artifact_type: STORYBOARD_PROMPT_DRAFT_ARTIFACT,
    draft_kind: 'prompt_text_plain',
    input: normalizeStoryboardDirectorInput(input),
    original_text: message.content,
    segments: parsed.segments,
    visual_asset_plan: plan(selected, parsed.assets) as PlainPromptDraft['visual_asset_plan'],
    ...(warnings.length ? { import_warnings: warnings } : {}),
  };
  return {
    message_id: message.id,
    commit_key: `plain-prompt-draft:${digest(JSON.stringify(payload))}`,
    schema_version: STORYBOARD_PROMPT_DRAFT_SCHEMA,
    source: 'legacy_text_blocks',
    phase: 'draft',
    expected_input: input,
    segments: [],
    machine_payload: payload as unknown as StructuredAgentOutputReadyDetail["machine_payload"],
  };
}

export function parsePlainPromptDraftImport(value: unknown): StoryboardCanvasImportPlan | null {
  if (!record(value) || !record(value.machine_payload) || typeof value.message_id !== 'string') return null;
  const payload = value.machine_payload;
  if (payload.schema_version !== STORYBOARD_PROMPT_DRAFT_SCHEMA || payload.artifact_type !== STORYBOARD_PROMPT_DRAFT_ARTIFACT
    || payload.draft_kind !== 'prompt_text_plain' || typeof payload.original_text !== 'string' || !record(payload.input)) return null;
  const input = normalizeStoryboardDirectorInput(payload.input);
  const rebuilt = buildPlainPromptDraftDetail({ id: value.message_id, role: 'assistant', content: payload.original_text }, input);
  if (!rebuilt || rebuilt.commit_key !== value.commit_key || JSON.stringify(rebuilt.machine_payload) !== JSON.stringify(payload)) return null;
  const draft = rebuilt.machine_payload as unknown as PlainPromptDraft;
  const executionMode = storyboardExecutionModeFromIntake(draft.input) ?? 'ordinary';
  return {
    schemaVersion: STORYBOARD_PROMPT_DRAFT_SCHEMA,
    artifactType: STORYBOARD_PROMPT_DRAFT_ARTIFACT,
    phase: 'draft',
    promptDraft: true,
    intakeVerified: false,
    executionMode,
    commitKey: rebuilt.commit_key,
    messageId: value.message_id,
    sourceScript: draft.input.segmented_script,
    originalInput: draft.input,
    legacyDraftWarning: [WARNING, ...(draft.import_warnings ?? [])].join(' '),
    settings: {
      directorMode: draft.input.director_mode,
      directorLabel: STORYBOARD_DIRECTOR_MODE_LABELS[draft.input.director_mode],
      targetDurationSeconds: draft.input.target_duration_seconds,
      animationStyle: draft.input.animation_style,
      aspectRatio: draft.input.aspect_ratio,
    },
    segments: draft.segments.map((segment) => ({
      segmentId: `plain_${segment.source_index}`,
      sourceIndex: segment.source_index,
      narration: segment.narration,
      imagePrompt: segment.image_prompt,
      videoPrompt: segment.video_prompt,
      panelCount: 4,
      layout: 'two_by_two',
      pacingMode: 'medium',
      actualShotCount: 0,
      shotTimeRanges: [],
      panoramicAnchorRole: null,
      continuityLinks: [],
      characterAssets: segment.asset_ids,
      semanticVisualizations: [],
    })),
  };
}

/** 没有接收卡的导演（如原版微调测试版）：用回复自身的段落标题推导输入，默认普通模式。 */
export function buildPlainPromptDraftDetailFromReply(
  message: { id: string; role: string; content: string; isStreaming?: boolean; error?: string; streamStatus?: string },
): StructuredAgentOutputReadyDetail | null {
  const headings = [...message.content.matchAll(/(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?(?:段落|分段|第)\s*(\d+)\s*(?:段)?(?:\*\*)?\s*[｜|:：\-—]?\s*([^\n]*)/gu)];
  const narrations: string[] = [];
  for (const match of headings) {
    const narration = narrationOf(match[2] ?? '');
    if (narration) narrations.push(narration);
  }
  if (!narrations.length) return null;
  const segmented = narrations.map((narration, index) => `${index + 1}.【${narration}】`).join('\n');
  const input = normalizeStoryboardDirectorInput({
    segmented_script: segmented,
    aspect_ratio: '16:9',
    target_duration_seconds: 10,
    animation_style: '未指定（以回复提示词为准）',
    visual_asset_mode: '普通模式',
    special_notes: '',
  });
  return buildPlainPromptDraftDetail(message, input);
}