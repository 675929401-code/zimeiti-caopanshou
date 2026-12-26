import { StoryboardVisualAssetPlanSchema } from './storyboard-workbench';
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

const WARNING = '已按分段导入生图和视频提示词，请在工作台核对后生成。';
const IMAGE_LABEL = /^(?:故事板分镜图文生图|故事板生图|文生图|生图|图片|图像|分镜图|storyboard\s*image)\s*(?:Prompt|提示词)(?:\s*[（(][^()（）\n]{1,80}[）)])?\s*(?:[:：](?:第一个代码框.*)?)?$/iu;
const VIDEO_LABEL = /^(?:图生视频|文生视频|视频|video)\s*(?:Prompt|提示词)(?:\s*[（(][^()（）\n]{1,80}[）)])?\s*(?:[:：](?:第二个代码框.*)?)?$/iu;
const SEGMENT_HEADING = /^(?:(?:(?:原文案(?:内容)?)?段落|分段|分镜段)\s*(\d+)|第\s*(\d+)\s*段)(?:\s*[（(]分段文案[）)])?(?=[\s｜|:：＋+【—-]|$)\s*[｜|:：＋+—-]?\s*(.*)$/u;
function segmentHeading(line: string) {
  const named = line.match(SEGMENT_HEADING);
  if (named) return { index: Number(named[1] || named[2]), narration: narrationOf(named[3]) };
  const numbered = line.match(/^(\d+)\s*\\?[.、]\s*【([^】]+)】$/u);
  return numbered ? { index: Number(numbered[1]), narration: numbered[2].trim() } : undefined;
}
const ASSET_HEADING = /^视觉资产\s*\d*\s*[:：]\s*(.+)$/u;
const FENCE_LINE = /^(\x60{3,}|~{3,})(.*)$/u;
function headingText(line: string) {
  return line.trim().replace(/^#{1,6}\s*/u, '').replace(/\*\*/gu, '').trim();
}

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
  const quoted = raw.match(/^(?:(?:原?文案|原文)\s*[:：]\s*)?【([^】]+)】/u)?.[1];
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
  let fence = '';
  const segments: PlainSegment[] = [];
  const assets: PlainAsset[] = [];
  let currentIndex = 0;
  let fieldClosed = false;
  const observed = inspectStoryboardReply(body).narrations;
  let currentKind: 'image' | 'video' | null = null;
  let currentAsset: { name: string; body: string[] } | null = null;
  let imageBuffer: string[] = [];
  let videoBuffer: string[] = [];
  let invalidAsset = false;
  const flushAsset = () => {
    if (!currentAsset) return;
    const prompt = currentAsset.body.join('\n').trim();
    const name = currentAsset.name;
    const role = /^(?:人物|人类|角色|character)(?:\s|[·:：-]|$)/iu.test(name) ? 'character'
      : /宠物|动物|狗|猫|pet/iu.test(name) ? 'pet' : /人物|人类|角色|character/iu.test(name) ? 'character' : undefined;
    if (!role || !prompt || prompt.length > 50000 || assets.length >= 16 || assets.some(asset => asset.name === name)) invalidAsset = true;
    else {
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
    currentKind = null;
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
    const delimiter = trimmed.match(FENCE_LINE);
    if (fence) {
      if (delimiter && delimiter[1][0] === fence[0] && delimiter[1].length >= fence.length && !delimiter[2].trim()) { fence = ''; fieldClosed = true; continue; }
      if (currentAsset) currentAsset.body.push(rawLine);
      else if (currentKind === 'image') imageBuffer.push(rawLine);
      else if (currentKind === 'video') videoBuffer.push(rawLine);
      continue;
    }
    if (delimiter) {
      if (fieldClosed || (!currentKind && !currentAsset) || !/^(?:text|txt|prompt)?$/iu.test(delimiter[2].trim())) return null;
      fence = delimiter[1];
      continue;
    }
    const heading = headingText(trimmed);
    if (!trimmed) {
      if (currentKind === 'image') imageBuffer.push('');
      else if (currentKind === 'video') videoBuffer.push('');
      else if (currentAsset) currentAsset.body.push('');
      continue;
    }
    const segmentMatch = segmentHeading(heading);
    if (segmentMatch) {
      flushSegment();
      flushAsset();
      const nextIndex = segmentMatch.index;
      fieldClosed = false;
      if (nextIndex !== currentIndex + 1 || segments.length !== currentIndex) return null;
      const narration = segmentMatch.narration || observed[nextIndex - 1];
      const original = originals[nextIndex - 1]?.narration;
      if (!original || (narration && narration !== original)) return null;
      currentIndex = nextIndex;
      continue;
    }
    const assetMatch = heading.match(ASSET_HEADING);
    if (assetMatch) {
      if (currentIndex || mode(input) !== 'selected' || assets.length >= 16) return null;
      flushAsset();
      fieldClosed = false;
      currentAsset = { name: assetMatch[1], body: [] };
      continue;
    }
    if (currentAsset && /^(?:三视图生图|角色参考图|视觉资产)\s*(?:Prompt|提示词)[:：]?$/iu.test(heading)) continue;
    if (IMAGE_LABEL.test(heading) || VIDEO_LABEL.test(heading)) {
      const kind = IMAGE_LABEL.test(heading) ? 'image' : 'video';
      if (!currentIndex || currentAsset || currentKind === kind || (kind === 'image' ? imageBuffer : videoBuffer).length) return null;
      currentKind = kind;
      fieldClosed = false;
      continue;
    }
    if (fieldClosed) continue;
    if (MATERIAL_SUFFIX.test(trimmed) && !currentKind && !currentAsset) continue;
    if (currentAsset) { currentAsset.body.push(trimmed); continue; }
    if (currentKind === 'image') imageBuffer.push(trimmed);
    else if (currentKind === 'video') videoBuffer.push(trimmed);
  }
  if (fence) return null;
  flushSegment();
  flushAsset();
  if (invalidAsset || segments.length !== originals.length) return null;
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
  if (!StoryboardVisualAssetPlanSchema.safeParse(plan(selected, parsed.assets)).success) return null;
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
    visualAssetPlan: StoryboardVisualAssetPlanSchema.parse(draft.visual_asset_plan),
    importWarnings: draft.import_warnings,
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

/** Only top-level headings describe cards. Numbered shots inside prompt fences are literal content. */
export function inspectStoryboardReply(text: string) {
  const narrations: string[] = [];
  const declarations = new Set<string>();
  let hasAssets = false;
  let fence = '';
  let segmentError = '';
  let modeError = '';
  let inPrompts = false;
  let pendingNarration = false;
  for (const line of text.split(/\r?\n/u)) {
    const delimiter = line.trim().match(FENCE_LINE);
    if (delimiter) {
      if (!fence) fence = delimiter[1];
      else if (delimiter[1][0] === fence[0] && delimiter[1].length >= fence.length && !delimiter[2].trim()) fence = '';
      continue;
    }
    if (fence) continue;
    const heading = headingText(line);
    const segment = segmentHeading(heading);
    if (segment) {
      const index = segment.index;
      if (index !== narrations.length + 1 && !segmentError) segmentError = '分段编号应为 ' + (narrations.length + 1) + '，实际为 ' + index + '。请补齐缺段或修正重复编号。';
      narrations.push(segment.narration);
      pendingNarration = !segment.narration;
      inPrompts = true;
      continue;
    }
    if (IMAGE_LABEL.test(heading) || VIDEO_LABEL.test(heading)) {
      pendingNarration = false;
      inPrompts = true;
    }
    if (pendingNarration && heading) {
      pendingNarration = false;
      if (!MATERIAL_SUFFIX.test(heading)) narrations[narrations.length - 1] = narrationOf(heading);
    }
    if (inPrompts) continue;
    if (ASSET_HEADING.test(heading)) hasAssets = true;
    const field = heading.match(/^(?:创作模式|执行模式|视觉资产模式|模式|execution_mode|visual_asset_mode)\s*[:：]\s*(.+)$/iu);
    if (!field) continue;
    const mode = storyboardExecutionModeFromIntake({ visual_asset_mode: field[1] });
    if (mode) declarations.add(mode);
    else modeError = '无法识别回复中的模式“' + field[1].slice(0,30) + '”。请指定普通模式、角色参考模式或串联模式。';
  }
  if (fence && !segmentError) segmentError = '提示词代码框尚未闭合，请补齐后再推送。';
  if (declarations.size > 1) modeError = '回复声明了多种创作模式，请保留一种后再推送。';
  const declaredMode = [...declarations][0];
  if (hasAssets && declaredMode && declaredMode !== 'reference') modeError = '模式声明与独立角色参考资产冲突，请核对创作模式。';
  return { narrations, declaredMode, hasAssets, segmentError, modeError };
}

/** Use only explicit clip settings. Shot time ranges, character counts and scene
 * numbers are not clip durations. Verified intake values always take precedence. */
export function readStoryboardDraftSettings(text: string) {
  const ratios = new Set(text.match(/(?<!\d)(?:16\s*[:：]\s*9|9\s*[:：]\s*16|1\s*[:：]\s*1)(?!\d)/gu)?.map(ratio => ratio.replace(/\s*[:：]\s*/u, ':')));
  const durations = new Set<number>();
  for (const match of text.matchAll(/(?:^|[\n，,。；;|｜（(])[ \t*]*(?:(?:视频|片段|分段|单段|每段|目标视频)?时长\s*[:：=]?\s*|每段\s*)(\d+(?:\.\d+)?)\s*(?:秒|s\b)/giu)) {
    durations.add(Number(match[1]));
  }
  const [value] = durations;
  const duration = durations.size === 1 && (value === 8 || value === 15) ? value : 10;
  return { ratio: ratios.size === 1 ? [...ratios][0] : '16:9', duration } as const;
}

export function deriveStoryboardReplyInput(text: string, original?: StoryboardDirectorInput) {
  const { narrations, declaredMode, hasAssets, segmentError, modeError } = inspectStoryboardReply(text);
  if (segmentError || (!original?.visual_asset_mode && modeError) || !narrations.length || narrations.length > 100) return undefined;
  if (original) {
    // Split an unnumbered script only when every original character survives, in order.
    const compact = (value: string) => value.replace(/\s+/gu, '');
    if (!original.visual_asset_mode) {
      const numbered = parseSegmentedScript(original.segmented_script);
      if (numbered.length === narrations.length && numbered.every((row, i) => !narrations[i] || row.narration === narrations[i])) {
        return normalizeStoryboardDirectorInput({ ...original, visual_asset_mode: declaredMode || (hasAssets ? 'reference' : 'ordinary') });
      }
    }
    if (narrations.some(n => !n) || compact(original.segmented_script) !== compact(narrations.join(''))) return undefined;
  }
  const { ratio, duration } = readStoryboardDraftSettings(text);
  return normalizeStoryboardDirectorInput({
    animation_style: '未指定（以回复提示词为准）',
    aspect_ratio: ratio,
    target_duration_seconds: duration,
    ...original,
    segmented_script: narrations.map((narration, index) => (index + 1) + '.【' + (narration || '分段 ' + (index + 1)) + '】').join('\n'),
    visual_asset_mode: original?.visual_asset_mode || (declaredMode === 'chained' ? '串联模式' : declaredMode === 'reference' || hasAssets ? '角色参考模式' : '普通模式'),
  });
}
