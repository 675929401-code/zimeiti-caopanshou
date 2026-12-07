'use client';
import {IntentRouteLink} from '@/components/intent-route-link';
import './workspace.css';
import VoicePortrait from '@/components/vs/VoicePortrait';
import VoiceStudioArtwork from '@/components/vs/VoiceStudioArtwork';
import { useVoiceFavorites } from '@/hooks/use-voice-favorites';

import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { AudioLines, Check, FileText, Headphones, Heart, History, LoaderCircle, MessagesSquare, Mic2, Music2, PencilLine, Play, Settings2, Square, User } from 'lucide-react';
import { loadPreview } from '@/lib/vs/preview-cache';
import Button from '@/components/vs/ui/Button';
import Slider from '@/components/vs/ui/Slider';
import Select from '@/components/vs/ui/Select';
import AudioPlayer from '@/components/vs/AudioPlayer';
import AudioDownloadButton from '@/components/vs/AudioDownloadButton';
import VoiceGenerationHistory from '@/components/vs/VoiceGenerationHistory';
import { ARK_AUDIO_TASKS, isArkAudioTask, TTS3_MODEL, TTS3_MAX_TEXT, TTS3_SAMPLE_RATES } from '@/lib/vs/advanced-voice-config';
import VoiceWorkspaceModelMenu, { type VoiceWorkspaceModel } from '@/components/vs/VoiceWorkspaceModelMenu';
import { VoiceMediaInput, VoiceMediaResults, VoiceMediaTaskSwitcher, uploadVoiceMedia, type VoiceDubbingSubtitle, type VoiceMediaMode, type VoiceMediaSource } from '@/components/vs/VoiceMediaWorkspace';
import { useVoiceMediaRecovery } from '@/components/vs/useVoiceMediaRecovery';
import { readVoiceArtifacts, type VoiceArtifact } from '@/lib/vs/voice-artifacts';
import VoiceAudioComposer from '@/components/vs/VoiceAudioComposer';
import VoiceAudioShowcase, { seedAudioPreviewDirectory, type VoiceAudioScene, type VoiceMediaTemplate } from '@/components/vs/VoiceAudioShowcase';
import { VOICE_LONG_TEXT_LIMIT, VOICE_SINGLE_TEXT_LIMIT } from '@/lib/vs/voice-workspace-limits';
import VoiceWorkspaceUsage from '@/components/vs/VoiceWorkspaceUsage';
import type { VoiceGeneration } from '@/lib/types';
import { canLoadVoiceHistoryForRetry, voiceHistoryRetryUnavailableReason } from '@/lib/voice-history-retry';
import { isVoiceQuoteRejection, readVoiceQuoteConfirmation, type VoiceQuoteConfirmation } from '@/lib/voice-quote-confirmation';
import { ARK_SEED_AUDIO_MODEL, SEED_AUDIO_LIMITS, seedAudioSampleRates } from '@/lib/vs/seed-audio-config';
import { applyPresetAudioVoice, buildNarratedAudioPrompt, isStructuredSpeechPrompt, SPEECH_WAND_INPUT_LIMIT, type SpeechLayout } from '@/lib/vs/seed-audio-prompt';
import { getGradient } from '@/lib/vs/avatar';
import type { UserVoiceDto } from '@/lib/vs/user-voice-dto';
import { useApp } from '@/contexts/app-context';
import { resolveWorkbenchIdentity, workbenchUserStorageKey, type WorkbenchIdentity } from '@/lib/workbench-user-storage';
import {
  buildClientRequestFingerprint,
  clearBrowserClientAttempt,
  resolveBrowserClientAttempt,
} from '@/lib/browser-client-attempt';
import {
  MAX_REFERENCE_AUDIO_BYTES,
  REFERENCE_AUDIO_DEFAULT_DURATION_SECONDS,
} from '@/lib/vs/reference-audio-contract';
import { extractReferenceAudioFromShareLink } from '@/lib/vs/reference-audio-extraction';
import {
  ReferenceAudioChargeConfirm,
  ReferenceAudioRuntimeStatus,
  useReferenceAudioRuntimeGate,
} from '@/components/vs/ReferenceAudioExtractionGate';
import {
  RESOURCE_IDS,
  MODEL_VERSIONS,
  AUDIO_FORMATS,
  SAMPLE_RATES,
  EXPLICIT_LANGUAGES,
  EXPLICIT_DIALECTS,
  SYNTHESIS_PRESETS,
  isCommandSupported,
  isDialectSupported,
} from '@/lib/vs/voices-data';

// Generated files must have a supported audio container for validation,
// persistent storage and browser playback. Raw PCM is not a file delivery mode.
const FILE_AUDIO_FORMATS = AUDIO_FORMATS.filter((format) => format.value !== 'pcm');

interface Voice {
  id: string;
  recordId?: string;
  resourceId?: string;
  speakerId: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  gender: string;
  language?: string;
  engine?: string;
  demoUrl?: string;
}

function requiresExistingIclModel(voice: Voice | null) {
  return Boolean(voice?.recordId) || voice?.resourceId === 'seed-icl-2.0';
}

interface VoiceResult {
  artifacts?: VoiceArtifact[];
  audioUrl: string;
  duration: number;
  subtitles?: Array<{ text: string; startMs: number; endMs: number }>;
  logId?: string;
  generationId?: string;
  providerTaskId?: string;
  cost?: number;
  warnings?: string[];
  quotedCredits?: number;
  retailPrice?: number;
  asset?: {
    id?: string;
    storageKey?: string;
    storageProvider?: string;
    contentType?: string;
    size?: number;
  } | null;
}

interface AudioGenReference {
  assetId: string;
  url: string;
  name: string;
  source: 'upload' | 'link';
  templateFile?: string;
}

// Official 1.0 voice table marks these two voices as MIX-supported:
// https://docs.volcengine.com/docs/6561/1257544?lang=zh (2026-08-31).
const MIX_VOICES: Voice[] = [
  { id: 'zh_female_shuangkuaisisi_moon_bigtts', speakerId: 'zh_female_shuangkuaisisi_moon_bigtts', name: '爽快思思（TTS 1.0）', description: '官方支持混音的 1.0 音色', category: '混音', tags: ['MIX'], gender: 'female' },
  { id: 'zh_male_wennuanahu_moon_bigtts', speakerId: 'zh_male_wennuanahu_moon_bigtts', name: '温暖阿虎（TTS 1.0）', description: '官方支持混音的 1.0 音色', category: '混音', tags: ['MIX'], gender: 'male' },
];
const MODEL_VERSION_LABELS: Record<typeof MODEL_VERSIONS[number]['value'], string> = {
  auto: '自动（表现力增强版）',
  'seed-tts-2.0-standard': '标准版',
  'seed-tts-2.0-expressive': '表现力增强版',
};

function customerVoiceError(value: unknown, fallback = '语音生成暂未完成，请稍后重试') {
  const detail = typeof value === 'string' ? value.trim() : '';
  if (/failed to fetch|networkerror|load failed/iu.test(detail)) return fallback;
  if (/余额不足|积分不足|额度不足/u.test(detail)) return '当前余额不足，请充值后重试。';
  if (/文本|音色|音频|格式|长度|参数/u.test(detail) && /无效|缺少|错误|过长|不支持/u.test(detail)) {
    return '当前输入未通过检查，请调整后重试。';
  }
  if (/API|HTTP|provider|供应商|上游|渠道|密钥|后台|数据库|迁移|作业键|预占|终态|落库/iu.test(detail)) return fallback;
  return detail || fallback;
}

const SYNTHESIS_ACTION_LABELS = {
  single: '开始合成',
  dual: '开始双人合成',
  'long-text': '合成长文配音',
  mix: '开始混音合成',
  'audio-gen': '生成音频',
} as const;

const SAMPLE_TEXTS = [
  { label: '新闻播报', text: '各位观众晚上好，今天是2026年7月19日，欢迎收看今天的新闻联播。' },
  { label: '广告配音', text: '限时特惠，全场五折起！错过今天，再等一年！赶快行动吧！' },
  { label: '有声阅读', text: '夜色渐浓，城市的灯火次第亮起。每个人都在为自己的生活奔波，从未停歇。' },
  { label: '情感独白', text: '你知道吗，有时候我真的很想你。但我知道，我们已经回不去了。' },
  { label: '客服播报', text: '您好，欢迎致电智音客服中心。普通话请按1，For English please press 2。' },
  { label: '故事讲述', text: '从前有一座山，山上有一座庙，庙里有一个老和尚和一个小和尚。' },
];

const DUAL_SAMPLE_TEXTS = [
  { label: '客服对话', text1: '您好，请问有什么可以帮您的？', text2: '我想咨询一下退款的事情。' },
  { label: '情感对白', text1: '你知道吗，我一直在等你。', text2: '对不起，我已经有了新的生活。' },
  { label: '商务洽谈', text1: '王总，这个方案我们考虑了很久。', text2: '说说你的想法吧，我很感兴趣。' },
];

let pricingRequest: { revision: number; promise: Promise<string[]> } | null = null;
function loadEnabledPricingModels(revision: number) {
  if (pricingRequest?.revision === revision) return pricingRequest.promise;
  const promise = fetch('/api/voice/pricing', { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    .then(async response => {
      const data = await response.json();
      if (!response.ok || data.success !== true || !Array.isArray(data.data)) throw new Error('MODEL_LIST_UNAVAILABLE');
      return data.data.flatMap( (item: { modelId?: unknown; priceReady?: boolean }) => item.priceReady === true && typeof item.modelId === 'string' ? [item.modelId] : []);
    })
    .catch(error => {
      if (pricingRequest?.promise === promise) pricingRequest = null;
      throw error;
    });
  pricingRequest = { revision, promise };
  return promise;
}

function shouldReleaseVoiceAttempt(response: Response, payload: Record<string, any>): boolean {
  if (response.ok && payload.success === true) return true;
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
  const terminal = String(data.terminalStatus || data.state || '').toLowerCase();
  if (['completed', 'failed', 'refunded'].includes(terminal)) return true;
  if (data.provider_call_started === false || payload.provider_call_started === false) return true;
  const hasDurableRequest = Boolean(data.requestId || data.request_id);
  return !hasDurableRequest
    && response.status >= 400
    && response.status < 500
    && ![408, 409, 425, 429].includes(response.status);
}

interface VoiceCatalogSourceStatus {
  id: 'official' | 'user';
  label: string;
  loading: boolean;
  error: string;
  onRetry: () => void;
}

interface VoicePickerCardProps {
  title: string;
  icon: React.ReactNode;
  searchVal: string;
  onSearch: (value: string) => void;
  catVal: string;
  onCat: (value: string) => void;
  categories: string[];
  filtered: Voice[];
  selected: Voice | null;
  onSelect: (voice: Voice) => void;
  favorites: Set<string>;
  onToggleFavorite: (speakerId: string) => void;
  onPreview: (speakerId: string, category: string) => void;
  previewingSpeaker: string | null;
  previewLoading: string | null;
  previewError: string | null;
  catalogSources: VoiceCatalogSourceStatus[];
  totalCount?: number;
  h?: string;
}

function VoicePickerCard({
  title,
  icon,
  searchVal,
  onSearch,
  catVal,
  onCat,
  categories,
  filtered,
  selected,
  onSelect,
  favorites,
  onToggleFavorite,
  onPreview,
  previewingSpeaker,
  previewLoading,
  previewError,
  catalogSources,
  totalCount,
  h = 'h-[360px]',
}: VoicePickerCardProps) {
  const VOICE_BATCH_SIZE = 24;
  const [visibleCount, setVisibleCount] = useState(VOICE_BATCH_SIZE);
  useEffect(() => { setVisibleCount(VOICE_BATCH_SIZE); }, [searchVal, catVal]);
  const visibleVoices = filtered.slice(0, visibleCount);
  const selectedInFilter = selected && filtered.some(voice => voice.speakerId === selected.speakerId);
  const catalogPending = catalogSources.some(source => source.loading);
  const catalogFailed = catalogSources.some(source => source.error);
  const hasFilters = Boolean(searchVal.trim()) || catVal !== '全部';
  const renderedVoices = selectedInFilter && !visibleVoices.some(voice => voice.speakerId === selected.speakerId)
    ? [selected, ...visibleVoices]
    : visibleVoices;

  return (
    <div data-voice-picker={title} aria-busy={catalogPending} className={`vs-voice-picker bg-[var(--vs-card)] border border-[var(--vs-border)] rounded-2xl overflow-hidden flex flex-col ${h}`}>
      <div className="vs-voice-picker-heading px-5 py-3.5 flex items-center gap-2.5 border-b border-[var(--vs-border)] shrink-0 bg-[var(--vs-surface)]/30">
        {icon}
        <span className="font-semibold text-[var(--vs-text)] text-base leading-6">{title}</span>
        {totalCount !== undefined && <span className="vs-ark-catalog-count">{totalCount} 款</span>}
      </div>
      <div className="vs-voice-filters p-4 space-y-3.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-medium text-[var(--vs-text)] shrink-0">搜索音色</span>
          <input
            aria-label={`${title}搜索`}
            className="h-9 min-w-0 flex-1 px-3 py-1 rounded-lg bg-[var(--vs-surface)] border border-[var(--vs-border)] text-[var(--vs-text)] placeholder-[var(--vs-text-secondary)] text-sm leading-5 focus:outline-none focus:border-[var(--vs-primary)]/50 focus-visible:ring-2 focus-visible:ring-[var(--vs-primary)]/20"
            placeholder="名称或ID..."
            value={searchVal}
            onChange={event => onSearch(event.target.value)}
          />
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-medium text-[var(--vs-text)] shrink-0">音色分类</span>
          <select
            aria-label={`${title}分类`}
            className="h-9 min-w-0 flex-1 px-3 py-1 rounded-lg bg-[var(--vs-surface)] border border-[var(--vs-border)] text-[var(--vs-text)] text-sm leading-5 focus:outline-none focus:border-[var(--vs-primary)]/50 focus-visible:ring-2 focus-visible:ring-[var(--vs-primary)]/20 cursor-pointer"
            value={catVal}
            onChange={event => onCat(event.target.value)}
          >
            {categories.map(category => (
              <option key={category} value={category}>
                {category === '全部' ? '全部音色' : category === '我的收藏' ? '★ 我的收藏' : category}
              </option>
            ))}
          </select>
        </div>
        {hasFilters && <button
          type="button"
          aria-label={`${title}清除筛选`}
          className="text-sm text-[var(--vs-primary)] underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--vs-primary)]"
          onClick={() => { onSearch(''); onCat('全部'); }}
        >清除筛选</button>}
        {selected && <p title={`已选：${selected.name}`} className="vs-selected-voice text-xs text-[var(--vs-text-secondary)]">
          已选：{selected.name}{!selectedInFilter && '（未显示在当前列表中）'}
        </p>}
        {catalogSources.map(source => source.loading ? (
          <p key={source.id} role="status" data-voice-catalog-source={source.id} data-catalog-state="loading" className="text-sm text-[var(--vs-text-secondary)]">
            正在读取{source.label}…
          </p>
        ) : source.error ? (
          <div key={source.id} role="alert" data-voice-catalog-source={source.id} data-catalog-state="error" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-[var(--vs-border)] bg-[var(--vs-surface)] px-3 py-2 text-sm text-[var(--vs-text)]">
            <span>{source.error}</span>
            <button type="button" onClick={source.onRetry} className="text-[var(--vs-primary)] underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--vs-primary)]">
              重新读取{source.label}
            </button>
          </div>
        ) : null)}
      </div>
      <div className="vs-voice-scroll flex-1 min-h-0 overflow-y-auto px-3 pb-3">
        <div className="vs-voice-grid">
          {renderedVoices.map(voice => {
            const isFav = favorites.has(voice.speakerId);
            const isSelected = selected?.speakerId === voice.speakerId;
            const gradient = getGradient(voice.gender);
            const isThisPlaying = previewingSpeaker === voice.speakerId;
            const isThisLoading = previewLoading === voice.speakerId;

            return (
              <div
                key={voice.speakerId}
                role="button"
                tabIndex={0}
                data-workbench-control="choice"
                data-voice-option={voice.speakerId}
                aria-pressed={isSelected}
                onClick={() => onSelect(voice)}
                onKeyDown={(event) => {
                  if (event.currentTarget !== event.target) return;
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelect(voice);
                  }
                }}
                className={`vs-voice-option group relative flex items-center gap-3 px-2.5 py-2 rounded-xl cursor-pointer transition-all border ${
                  isSelected
                    ? 'brand-action'
                    : 'border-transparent hover:border-[var(--vs-border)] hover:bg-[var(--vs-surface)]/50'
                }`}
              >
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    onPreview(voice.speakerId, voice.category);
                  }}
                  aria-label={`${isThisPlaying ? '停止试听' : isThisLoading ? '取消加载' : '试听'} ${voice.name}`}
                  className={`relative w-9 h-9 rounded-lg overflow-hidden bg-gradient-to-br ${gradient} shrink-0 flex items-center justify-center text-white text-xs font-bold ring-1 ring-white/10 active:scale-[0.92] transition-transform cursor-pointer`}
                  title={isThisPlaying ? '停止试听' : '点击试听'}
                >
                  <VoicePortrait speakerId={voice.speakerId} name={voice.name} gender={voice.gender} />
                  <span className={`absolute inset-0 flex items-center justify-center transition-opacity ${isThisPlaying || isThisLoading ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} bg-black/50`}>
                    {isThisLoading ? (
                      <span className="w-3 h-3 border-2 border-white/60 border-t-white rounded-full animate-spin" />
                    ) : isThisPlaying ? (
                      <Square className="w-3.5 h-3.5 text-white fill-white" />
                    ) : (
                      <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
                    )}
                  </span>
                </button>

                <div className="flex-1 min-w-0">
                  <div className="vs-voice-option-name flex items-center gap-2">
                    <span className={`text-sm font-semibold truncate ${isSelected ? 'text-[var(--brand-action-fg)]' : 'text-[var(--vs-text)]'}`}>
                      {voice.name}
                    </span>
                    {voice.tags?.[0] && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-cyan-400/10 text-cyan-300 font-medium shrink-0 border border-cyan-400/15">
                        {voice.tags[0]}
                      </span>
                    )}
                  </div>
                  <div className={`text-[11px] truncate mt-0.5 leading-tight ${isSelected ? "text-[var(--brand-action-fg)]" : "text-[var(--vs-text-muted)]"}`}>
                    {voice.description}
                  </div>
                </div>

                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleFavorite(voice.speakerId);
                  }}
                  aria-label={`${isFav ? '取消收藏' : '收藏'} ${voice.name}`}
                  aria-pressed={isFav}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all shrink-0 ${
                    isFav
                      ? 'text-rose-400 bg-rose-400/10 hover:bg-rose-400/20'
                      : 'text-[var(--vs-text-muted)] hover:text-rose-400 hover:bg-rose-400/10'
                  }`}
                  title={isFav ? '取消收藏' : '收藏'}
                >
                  <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                </button>
              </div>
            );
          })}
          {filtered.length === 0 && !catalogPending && !catalogFailed && (
            <div className="py-12 text-center text-sm text-[var(--vs-text-muted)]">
              {hasFilters ? '没有匹配的音色' : '暂无音色'}
            </div>
          )}
          {filtered.length > visibleCount && (
            <button
              type="button"
              className="w-full rounded-lg border border-[var(--vs-border)] px-3 py-2 text-xs text-[var(--vs-text-muted)] hover:border-[var(--vs-primary)]/40 hover:text-[var(--vs-text)]"
              aria-label={`${title}显示更多音色，当前显示 ${Math.min(visibleCount, filtered.length)} 个，共 ${filtered.length} 个`}
              onClick={() => setVisibleCount(count => Math.min(filtered.length, count + VOICE_BATCH_SIZE))}
            >
              显示更多音色 · {Math.min(visibleCount, filtered.length)} / {filtered.length}
            </button>
          )}
          {filtered.length > VOICE_BATCH_SIZE && visibleCount >= filtered.length && (
            <button
              type="button"
              className="w-full rounded-lg px-3 py-2 text-xs text-[var(--vs-text-muted)] hover:text-[var(--vs-text)]"
              aria-label={`${title}收起音色列表`}
              onClick={() => setVisibleCount(VOICE_BATCH_SIZE)}
            >
              收起音色列表
            </button>
          )}
        </div>
        {previewError && (
          <div className="mt-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-400 text-center">
            {previewError}
          </div>
        )}
      </div>
    </div>
  );
}

interface TextInputCardProps {
  title: string;
  icon: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  maxLen: number;
  h?: string;
  placeholder?: string;
  actionBtn?: React.ReactNode;
  children?: React.ReactNode;
}

function TextInputCard({
  title,
  icon,
  value,
  onChange,
  maxLen,
  h = 'min-h-[200px]',
  placeholder = '输入要合成的文本内容...',
  actionBtn,
  children,
}: TextInputCardProps) {
  return (
    <div data-voice-input-card={title} className={`vs-text-input-card bg-[var(--vs-card)] border border-[var(--vs-border)] rounded-2xl overflow-hidden flex flex-col ${h}`}>
      <div className="vs-input-heading px-5 py-3 flex items-center justify-between border-b border-[var(--vs-border)] shrink-0">
        <div className="flex items-center gap-2">
          {icon}
          <span className="font-medium text-[var(--vs-text)] text-[15px]">{title}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-[var(--vs-text-secondary)]">{value.length} / {maxLen.toLocaleString()} 字</span>
          {actionBtn}
        </div>
      </div>
      <div className="flex-1 min-h-0 p-4 flex flex-col">
        {children && <div className="mb-3">{children}</div>}
        <textarea
          aria-label={title}
          autoComplete="off"
          className="vs-text-input-control flex-1 w-full resize-none bg-[var(--vs-surface)] rounded-xl p-4 text-[var(--vs-text)] placeholder-[var(--vs-text-secondary)] text-sm leading-relaxed"
          placeholder={placeholder}
          value={value}
          maxLength={maxLen}
          onChange={event => onChange(event.target.value)}
        />
      </div>
    </div>
  );
}

function WorkspaceContent() {
  const { state } = useApp();
  const identity = resolveWorkbenchIdentity(state.auth);
  if (!identity) return <div className="min-h-screen p-8 text-center text-[var(--vs-text)]"><p role="status">请登录后使用智音工坊</p><a href="/" className="mt-4 inline-block underline">返回主页登录</a></div>;
  return <UserVoiceWorkspace key={identity.userId} identity={identity} />;
}

function UserVoiceWorkspace({ identity }: { identity: WorkbenchIdentity }) {
  const auth = { token: identity.token };
  const referenceAudioGate = useReferenceAudioRuntimeGate(identity.token);
  const { pending: pendingMedia, pendingTask, completion: mediaCompletion, trackAttempt, untrackAttempt } = useVoiceMediaRecovery(identity);
  const [advanced, setAdvanced] = useState<{ modelIds: string[]; tts3Voices: Voice[] }>({ modelIds: [], tts3Voices: [] });
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/voice/advanced-capabilities', { signal: controller.signal,
      cache: 'no-store', headers: { Authorization: 'Bearer ' + identity.token } })
      .then(async response => {
        if (!response.ok) return;
        const { data } = await response.json();
        if (!controller.signal.aborted && Array.isArray(data?.modelIds) && Array.isArray(data.tts3Voices)) setAdvanced(data);
      }).catch(() => {});
    return () => controller.abort();
  }, [identity.token]);
  const hasAuthToken = !!auth?.token;
  const authHeaders: Record<string, string> = hasAuthToken ? { Authorization: `Bearer ${auth.token}` } : {};
  const [enabledPricingModels, setEnabledPricingModels] = useState<string[] | null>(null);
  const [pricingError, setPricingError] = useState('');
  const [pricingReload, setPricingReload] = useState(0);
  useEffect(() => {
    let active = true;
    setPricingError('');
    void loadEnabledPricingModels(pricingReload)
      .then(models => { if (active) setEnabledPricingModels(models); })
      .catch(() => { if (active) { setEnabledPricingModels(null); setPricingError('模型列表暂时无法读取'); } });
    return () => { active = false; };
  }, [pricingReload]);
  const { maxReferences, maxPromptLength: maxAudioPromptLength } = SEED_AUDIO_LIMITS[ARK_SEED_AUDIO_MODEL];
  const [mediaMode, setMediaMode] = useState<VoiceMediaMode>('describe');
  const [templateMode, setTemplateMode] = useState<VoiceMediaMode>('describe');
  const [appliedMediaTemplates, setAppliedMediaTemplates] = useState<Partial<Record<VoiceMediaMode, VoiceMediaTemplate>>>({});
  const loadingMediaTemplate = useRef(false);
  const [loadingTemplateSource, setLoadingTemplateSource] = useState(false);
  const [mediaSources, setMediaSources] = useState<Partial<Record<VoiceMediaMode, VoiceMediaSource>>>({});
  const [mediaTexts, setMediaTexts] = useState<Partial<Record<VoiceMediaMode, string>>>({});
  const [mediaLanguage, setMediaLanguage] = useState('en');
  const [dubbingBySubtitle, setDubbingBySubtitle] = useState(false);
  const [dubbingSubtitle, setDubbingSubtitle] = useState<VoiceDubbingSubtitle>();
  const mediaTask = mediaMode !== 'describe' ? ARK_AUDIO_TASKS[mediaMode] : undefined;
  const mediaSource = mediaSources[mediaMode];
  const needsMediaText = mediaMode !== 'video-translation';
  const usesReferenceTools = mediaMode === 'describe' || mediaMode === 'video-voiceover';

  const isModeAvailable = (value: string) => ((value === 'seed-audio' || value === 'audio-gen') && mediaTask
    ? advanced.modelIds.includes(mediaTask.modelId) : isBaseModeAvailable(value));
  const isBaseModeAvailable = (value: string) => ((value === 'single' || value === 'long-text') && preferredTtsModel === TTS3_MODEL && tts3Available) || enabledPricingModels?.includes(
    value === 'mix' ? 'seed-tts-1.0' : value === 'audio-gen' || value === 'seed-audio' ? ARK_SEED_AUDIO_MODEL : 'seed-tts-2.0',
  ) === true;
  const searchParams = useSearchParams();
  const preloadSpeaker = searchParams.get('speaker');
  const [mode, setMode] = useState<'single' | 'dual' | 'long-text' | 'mix' | 'audio-gen'>('single');
  const [preferredTtsModel, setPreferredTtsModel] = useState<'tts' | typeof TTS3_MODEL>('tts');
  const tts3Available = advanced.modelIds.includes(TTS3_MODEL);
  const isTts3 = tts3Available && preferredTtsModel === TTS3_MODEL && (mode === 'single' || mode === 'long-text');
  const [selectedTts3Voice, setSelectedTts3Voice] = useState<Voice | null>(null);
  const preloadHandledRef = useRef<string | null>(null);
  const [officialVoices, setOfficialVoices] = useState<Voice[]>([]);
  const [userVoices, setUserVoices] = useState<UserVoiceDto[]>([]);
  const voices = useMemo(() => [
    ...officialVoices, ...userVoices.filter(voice => voice.authorizationStatus !== 'unavailable'),
  ], [officialVoices, userVoices]);
  const [officialLoading, setOfficialLoading] = useState(true);
  const [userVoicesLoading, setUserVoicesLoading] = useState(true);
  const [officialError, setOfficialError] = useState('');
  const [userVoicesError, setUserVoicesError] = useState('');
  const [officialReload, setOfficialReload] = useState(0);
  const [userVoicesReload, setUserVoicesReload] = useState(0);
  const [selectedVoice, setSelectedVoice] = useState<Voice | null>(null);
  const [selectedVoice2, setSelectedVoice2] = useState<Voice | null>(null);
  const selectPrimaryVoice = (voice: Voice) => {
    preloadHandledRef.current = preloadSpeaker;
    setSelectedVoice(voice);
  };
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('全部');
  const [search2, setSearch2] = useState('');
  const [category2, setCategory2] = useState('全部');
  const [voiceFilter2, setVoiceFilter2] = useState<'all' | 'favorites' | 'cloned' | 'designed'>('all');
  const { favorites, favoriteError, toggleFavorite: saveFavorite } = useVoiceFavorites(identity.userId,auth?.token);
  const [previewingSpeaker, setPreviewingSpeaker] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewSequenceRef = useRef(0);
  const [voiceFilter, setVoiceFilter] = useState<'all' | 'favorites' | 'cloned' | 'designed'>('all');
  const [modeTexts, setModeTexts] = useState<Partial<Record<typeof mode, string>>>({});
  const [text2, setText2] = useState('');
  const [ssml, setSsml] = useState('');
  const [useSsml] = useState(false);

  const [pitch, setPitch] = useState(0);
  const [speed, setSpeed] = useState(0);
  const [volume, setVolume] = useState(0);
  const [synthesizing, setSynthesizing] = useState(false);
  const [result, setResult] = useState<VoiceResult | null>(null);
  const [audioOutputCount, setAudioOutputCount] = useState(1);
  const [audioBatch, setAudioBatch] = useState<{ key: string; outputs: VoiceResult[] } | null>(null);
  const [error, setError] = useState('');
  const [historyRestoreNotice, setHistoryRestoreNotice] = useState('');
  const [historyRefreshRevision, setHistoryRefreshRevision] = useState(0);
  useEffect(() => { if(favoriteError)setError(favoriteError); },[favoriteError]);

  const text = modeTexts[mode] ?? '';
  const setText = (value: string) => setModeTexts(previous => ({ ...previous, [mode]: value }));

  const [longTextStatus, setLongTextStatus] = useState<'idle' | 'submitted' | 'processing' | 'success' | 'failed'>('idle');
  const [longTextAudioUrl, setLongTextAudioUrl] = useState<string | null>(null);

  const [mixVoices, setMixVoices] = useState<Array<{ voice: Voice | null; factor: number }>>([
    { voice: null, factor: 0.5 },
    { voice: null, factor: 0.5 },
  ]);

  const [audioGenText, setAudioGenText] = useState('');
  const [narration, setNarration] = useState('');
  const [audioDirection, setAudioDirection] = useState('');
  const [audioInputMode, setAudioInputMode] = useState<'guided' | 'raw'>('guided');
  const [speechLayout, setSpeechLayout] = useState<SpeechLayout>('auto');
  const [appliedScene, setAppliedScene] = useState<{ title: string; id: string; speakerIds: string[] } | null>(null);
  const [sceneReferenceIndex, setSceneReferenceIndex] = useState(0);
  const [arrangingAudioPrompt, setArrangingAudioPrompt] = useState(false);
  const [audioPromptError, setAudioPromptError] = useState('');
  const [audioPromptStatus, setAudioPromptStatus] = useState('');
  const isNarrationComposer = mediaMode === 'describe';
  const guidedNarration = isNarrationComposer && audioInputMode === 'guided';
  const editorScene = isNarrationComposer && !guidedNarration ? appliedScene : null;
  const editorPrompt = mediaTask ? mediaTexts[mediaMode] || '' : guidedNarration ? audioDirection : audioGenText;
  const composedNarration = guidedNarration ? buildNarratedAudioPrompt(narration, audioDirection) : editorPrompt;
  const setPrompt = (value: string) => {
    if (mediaTask) setMediaTexts(previous => ({ ...previous, [mediaMode]: value }));
    else if (guidedNarration) setAudioDirection(value);
    else setAudioGenText(value);
  };
  const composeAudioPrompt = () => {
    if (audioGenText.trim() && audioGenText !== composedNarration && !window.confirm('用当前文案和声音要求替换已有的完整提示词？')) return;
    setAudioGenText(composedNarration);
    setAppliedScene(null);
    setAudioInputMode('raw');
    requestAnimationFrame(() => document.getElementById('voice-audio-prompt')?.focus());
  };
  const [narrationLinks, setNarrationLinks] = useState<AudioGenReference[]>([]);
  const [videoVoiceLinks, setVideoVoiceLinks] = useState<AudioGenReference[]>([]);
  const [audioGenLinkInput, setAudioGenLinkInput] = useState('');
  const [narrationVoiceSource, setNarrationVoiceSource] = useState<'prompt' | 'preset' | 'reference'>('prompt');
  const [videoVoiceSource, setVideoVoiceSource] = useState<'prompt' | 'preset' | 'reference'>('prompt');
  const [narrationSpeaker, setNarrationSpeaker] = useState('');
  const [videoVoiceSpeaker, setVideoVoiceSpeaker] = useState('');
  const videoVoiceover = mediaMode === 'video-voiceover';
  const [audioGenLinks, setAudioGenLinks] = videoVoiceover ? [videoVoiceLinks, setVideoVoiceLinks] as const : [narrationLinks, setNarrationLinks] as const;
  const [arkVoiceSource, setArkVoiceSource] = videoVoiceover ? [videoVoiceSource, setVideoVoiceSource] as const : [narrationVoiceSource, setNarrationVoiceSource] as const;
  const [arkSpeakerId, setArkSpeakerId] = videoVoiceover ? [videoVoiceSpeaker, setVideoVoiceSpeaker] as const : [narrationSpeaker, setNarrationSpeaker] as const;
  const [arkSearch, setArkSearch] = useState('');
  const [arkCategory, setArkCategory] = useState('全部');
  const [arkPresetVoices, setArkPresetVoices] = useState<Voice[]>([]);
  const [arkCatalogLoading, setArkCatalogLoading] = useState(true);
  const [arkCatalogError, setArkCatalogError] = useState('');
  const [arkCatalogReload, setArkCatalogReload] = useState(0);
  const showSeedAudioCatalog = mode === 'audio-gen' && usesReferenceTools;
  const arkCategories = useMemo(() => ['全部', '我的收藏', ...new Set(arkPresetVoices.map(voice => voice.category))], [arkPresetVoices]);
  const activeSpeakerIds = editorScene?.speakerIds ?? (arkSpeakerId ? [arkSpeakerId] : []);
  const selectedSpeakerId = activeSpeakerIds[editorScene ? sceneReferenceIndex : 0];
  const arkPresetVoice = arkPresetVoices.find(voice => voice.speakerId === selectedSpeakerId);
  const presetReferences = arkVoiceSource === 'preset'
    ? activeSpeakerIds.map(speakerId => arkPresetVoices.find(voice => voice.speakerId === speakerId))
    : [];
  const resolvedPresetReferences = presetReferences.filter(voice => voice !== undefined);
  const presetReady = presetReferences.length > 0 && resolvedPresetReferences.length === presetReferences.length;
  const presetVoiceNames = presetReady ? resolvedPresetReferences.map(voice => voice.name) : [];
  const arkSearchTerm = arkSearch.trim().toLowerCase();
  const filteredArkVoices = arkPresetVoices.filter(voice => {
    const matchesSearch = [voice.name, voice.speakerId, voice.description, voice.language || '', ...voice.tags]
      .some(value => value.toLowerCase().includes(arkSearchTerm));
    const matchesCategory = arkCategory === '全部' || (arkCategory === '我的收藏' ? favorites.has(voice.speakerId) : voice.category === arkCategory);
    return matchesSearch && matchesCategory;
  });
  const useAudioGenReference = arkVoiceSource === 'reference';
  const audioGenReferences = useAudioGenReference
    ? audioGenLinks.map(item => ({ assetId: item.assetId }))
    : presetReady ? resolvedPresetReferences.map(voice => ({ speaker: voice.speakerId })) : [];
  const usesPresetNarration = isNarrationComposer && presetVoiceNames.length > 0;
  const needsPresetDirection = usesPresetNarration && activeSpeakerIds.length === 1 &&
    !/@音频[1-6](?!\d)/u.test(composedNarration);
  const prompt = needsPresetDirection
    ? applyPresetAudioVoice(composedNarration, /^角色2[：:]/mu.test(composedNarration))
    : composedNarration;
  const audioGenVoiceReady = useAudioGenReference ? audioGenReferences.length > 0
    : arkVoiceSource === 'prompt' || presetReady;

  // 添加/删除音频生成参考链接
  const [extractingAudio, setExtractingAudio] = useState(false);
  const [showAudioGenChargeConfirm, setShowAudioGenChargeConfirm] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 上传本地参考音频
  const handleUploadAudio = async (file: File) => {
    if (file.size > MAX_REFERENCE_AUDIO_BYTES) {
      setError('参考音频不能超过 15MB，请压缩或截短后重试。');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (uploadingAudio || extractingAudio || synthesizing) return;
    if (audioGenLinks.length >= maxReferences) {
      setError(`最多添加 ${maxReferences} 条参考音频。`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    try {
      setUploadingAudio(true);
      setError('');
      const fd = new FormData();
      fd.append('file', file);
      fd.append('name', file.name.replace(/\.[^/.]+$/, '') || '参考音频');
      const resp = await fetch('/api/voice/upload?purpose=seed-audio', {
        method: 'POST',
        headers: authHeaders,
        body: fd,
      });
      const data = await resp.json();
      if (resp.ok && data.success && data.voice?.id && data.voice?.url) {
        setAudioGenLinks(previous => previous.some(item => item.assetId === String(data.voice.id))
          ? previous
          : [...previous, {
            assetId: String(data.voice.id),
            url: String(data.voice.url),
            name: String(data.voice.name || file.name),
            source: 'upload' as const,
          }]);
        setArkVoiceSource('reference');
      } else {
        setError(data.error || '音频上传失败');
      }
    } catch (e) {
      console.error('[audioGen] 上传失败:', e);
      setError('音频上传失败');
    } finally {
      setUploadingAudio(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };
  const requestAudioGenLink = () => {
    const url = audioGenLinkInput.trim();
    if (!url || extractingAudio || uploadingAudio || synthesizing) return;
    if (audioGenLinks.length >= maxReferences) {
      setError(`最多添加 ${maxReferences} 条参考音频。`);
      return;
    }
    if (!/douyin\.com|xiaohongshu\.com|iesdouyin\.com|v\.douyin\.com/i.test(url)) {
      setError('仅支持抖音或小红书分享链接；直接音频请使用“上传音频”。');
      return;
    }
    if (!referenceAudioGate.ready) {
      setError('视频解析通道或价格尚未就绪，暂不能提交链接提取。');
      return;
    }
    setError('');
    setShowAudioGenChargeConfirm(true);
  };
  const addAudioGenLink = async () => {
    const url = audioGenLinkInput.trim();
    if (!url || extractingAudio || uploadingAudio || synthesizing) return;
    if (audioGenLinks.length >= maxReferences) {
      setError(`最多添加 ${maxReferences} 条参考音频。`);
      return;
    }
    const isVideoLink = /douyin\.com|xiaohongshu\.com|iesdouyin\.com|v\.douyin\.com/i.test(url);
    if (!isVideoLink) {
      setError('仅支持抖音或小红书分享链接；直接音频请使用“上传音频”。');
      return;
    }
    try {
      setExtractingAudio(true);
      setShowAudioGenChargeConfirm(false);
      setError('');
      const extracted = await extractReferenceAudioFromShareLink({
        shareText: url,
        duration: REFERENCE_AUDIO_DEFAULT_DURATION_SECONDS,
        userId: identity.userId,
        token: identity.token,
      });
      setAudioGenLinks(previous => previous.some(item => item.assetId === extracted.assetId)
        ? previous
        : [...previous, {
          assetId: extracted.assetId,
          url: extracted.url,
          name: extracted.name,
          source: 'link' as const,
        }]);
      setArkVoiceSource('reference');
      setAudioGenLinkInput('');
    } catch (e) {
      console.error('[audioGen] 提取失败:', e);
      setError(e instanceof Error ? e.message : '链接音频提取失败');
    } finally {
      setExtractingAudio(false);
    }
  };
  const removeAudioGenLink = (idx: number) => {
    if (synthesizing) return;
    setAudioGenLinks(previous => previous.filter((_, i) => i !== idx));
    const removeReference = (draft: string) => draft.replace(/@音频([1-6])(?!\d)/gu, (match, number: string) => {
      const index = Number(number) - 1;
      if (index === idx) return '（待补充参考音频）';
      return index > idx ? '@音频' + index : match;
    });
    setAudioGenText(removeReference);
    setAudioDirection(removeReference);
    setMediaTexts(previous => ({ ...previous, 'video-voiceover': removeReference(previous['video-voiceover'] || '') }));
    if (audioGenLinks.length === 1) setArkVoiceSource('prompt');
  };
  const [modelVersion, setModelVersion] = useState<typeof MODEL_VERSIONS[number]['value']>('seed-tts-2.0-expressive');
  const [voiceQuote, setVoiceQuote] = useState<{ key: string; credits: number; retailPrice: number; confirmation: VoiceQuoteConfirmation; reservationSeconds?: number } | null>(null);
  const [quoteError, setQuoteError] = useState('');
  const [quoteRetry, setQuoteRetry] = useState(0);
  const currentVoice = isTts3 ? selectedTts3Voice : selectedVoice;
  const quoteSpeaker = currentVoice?.speakerId || currentVoice?.id || '';
  const firstRoleUsesIcl = !isTts3 && requiresExistingIclModel(selectedVoice);
  const secondRoleUsesIcl = mode === 'dual' && requiresExistingIclModel(selectedVoice2);
  const usesIclModel = firstRoleUsesIcl && (mode === 'single' || mode === 'long-text' || secondRoleUsesIcl);
  const defaultQuoteModel = modelVersion === 'auto' ? 'seed-tts-2.0-expressive' : modelVersion;
  const quoteModel = isTts3 ? TTS3_MODEL : usesIclModel || (mode === 'dual' && firstRoleUsesIcl) ? 'seed-icl-2.0' : defaultQuoteModel;
  const secondQuoteModel = secondRoleUsesIcl ? 'seed-icl-2.0' : defaultQuoteModel;
  const dualModelOverride = mode === 'dual' && secondQuoteModel !== quoteModel ? { model2: secondQuoteModel } : {};
  const quoteSpeaker2 = selectedVoice2?.speakerId || selectedVoice2?.id || '';
  const canonicalSingleInput = useSsml ? ssml.trim() : text.trim();
  const [audioFormat, setAudioFormat] = useState<'mp3' | 'wav' | 'ogg_opus'>('mp3');
  const [aigcTag, setAigcTag] = useState(false);
  const resolvedAudioFormat = isTts3 && audioFormat === 'wav' ? 'mp3' : audioFormat;
  const segmentedLongText = mode === 'long-text' && text.trim().length > (isTts3 ? TTS3_MAX_TEXT : VOICE_SINGLE_TEXT_LIMIT);
  const audioGenerationInput = {
    model: ARK_SEED_AUDIO_MODEL, textPrompt: needsMediaText ? prompt.trim() : '',
    references: usesReferenceTools ? audioGenReferences : [],
    ...(mediaTask ? { mediaTask: mediaMode, sourceAssetId: mediaSource?.assetId,
      ...(mediaMode === 'video-translation' ? {
        targetLanguage: mediaLanguage,
        ...(dubbingBySubtitle && dubbingSubtitle ? { dubbingSubtitleAssetId: dubbingSubtitle.assetId } : {}),
      } : {}) } : {}),
  };
  const quotePayload = mode === 'audio-gen' ? audioGenerationInput
    : mode === 'dual' ? { mode: 'dual', text: text.trim(), text2: text2.trim(), speaker: quoteSpeaker, speaker2: quoteSpeaker2, model: quoteModel, ...dualModelOverride }
    : mode === 'mix' ? { text: text.trim(), mixSpeakers: mixVoices.map(item => ({ speaker: item.voice?.speakerId || item.voice?.id || '', factor: item.factor })), model: 'seed-tts-1.0' }
    : mode === 'long-text' ? { mode, text: text.trim(), speaker: quoteSpeaker, model: quoteModel, format: resolvedAudioFormat, aigcTag: isTts3 ? false : aigcTag }
    : mode === 'single' && useSsml
      ? { mode, ssml: canonicalSingleInput, speaker: quoteSpeaker, model: quoteModel }
      : { mode, text: text.trim(), speaker: quoteSpeaker, model: quoteModel };
  const missingInputs: string[] = [];
  if (mode === 'audio-gen') {
    if (mediaTask && !mediaSource) missingInputs.push(mediaMode === 'audio-separation' ? '上传待分轨音频' : '上传视频');
    if (mediaMode === 'video-translation' && dubbingBySubtitle) {
      if (!dubbingSubtitle) missingInputs.push('上传目标语言 SRT 字幕');
      else if (mediaSource && dubbingSubtitle.duration > mediaSource.duration) missingInputs.push('上传结束时间未超出视频长度的字幕');
    }
    if (usesReferenceTools && !audioGenVoiceReady) missingInputs.push(useAudioGenReference ? '添加参考音频' : '选择官方音色');
    if (usesReferenceTools && audioGenReferences.length > maxReferences) missingInputs.push('将参考音频减少到 ' + maxReferences + ' 条以内');
    if (needsMediaText && !prompt.trim()) missingInputs.push(guidedNarration ? '填写口播文案' : '输入提示词');
    if (guidedNarration && speechLayout === 'dual' && narration.trim()) missingInputs.push('先用魔法棒整理双人台词');
    if (prompt.length > maxAudioPromptLength) missingInputs.push(`将提示词缩短至 ${maxAudioPromptLength.toLocaleString('zh-CN')} 字符以内`);
    if (usesReferenceTools && prompt.includes('（待补充参考音频）')) missingInputs.push('修正提示词中的参考音频引用');
    if (usesReferenceTools && [...prompt.matchAll(/@音频([1-6])(?!\d)/gu)].some(([, number]) =>
      Number(number) > audioGenReferences.length)) missingInputs.push('添加提示词引用的参考音频');
  } else if (mode === 'dual') {
    if (!quoteSpeaker || !quoteSpeaker2) missingInputs.push('为两个角色选择音色');
    if (!text.trim() || !text2.trim()) missingInputs.push('填写两个角色的台词');
  } else if (mode === 'mix') {
    if (mixVoices.length < 2 || mixVoices.some(item => !item.voice)) missingInputs.push('选齐混音音色');
    if (!text.trim()) missingInputs.push('输入文案');
  } else {
    if (!quoteSpeaker) missingInputs.push('选择音色');
    if (!canonicalSingleInput) missingInputs.push('输入文案');
    if (segmentedLongText && audioFormat === 'wav') missingInputs.push('将输出格式改为 MP3 或 OGG');
    if (segmentedLongText && !isTts3 && aigcTag) missingInputs.push('关闭数字水印');
  }
  const quoteInputsReady = missingInputs.length === 0 && !loadingTemplateSource;
  const quoteInputKey = JSON.stringify(quotePayload);
  const quoteReady = voiceQuote?.key === quoteInputKey;
  useEffect(() => {
    setVoiceQuote(null);
    setQuoteError('');
    if (!quoteInputsReady || !identity.token || !isModeAvailable(mode)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetch('/api/voice/tts', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${identity.token}` },
        body: JSON.stringify({ ...JSON.parse(quoteInputKey), operation: 'quote' }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      }).then(async response => {
        const result = await response.json();
        if (!response.ok || !result.success || result.data?.quoteOnly !== true) throw new Error(result.message || '费用暂时无法读取');
        const confirmation = readVoiceQuoteConfirmation(result.data.confirmation);
        if (!confirmation || confirmation.credits !== result.data.quotedCredits) throw new Error('费用暂时无法确认，请重新读取');
        if (!controller.signal.aborted) setVoiceQuote({ key: quoteInputKey, credits: confirmation.credits,
          retailPrice: confirmation.credits / confirmation.creditsPerYuan, confirmation, reservationSeconds: result.data.reservationSeconds });
      }).catch(error => { if (!controller.signal.aborted) setQuoteError(error instanceof TypeError ? '费用暂时无法读取' : error instanceof Error ? error.message : '费用暂时无法读取'); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [mode, quoteInputsReady, quoteInputKey, identity.token, quoteRetry, enabledPricingModels]);
  const [emotion, setEmotion] = useState('none');
  const [emotionIntensity, setEmotionIntensity] = useState(0.5);
  const [silenceFinal, setSilenceFinal] = useState(0);
  const [sampleRate, setSampleRate] = useState<typeof SAMPLE_RATES[number]>(24000);
  const audioGenerationRates = seedAudioSampleRates(audioFormat);
  const effectiveSampleRate = isTts3 && resolvedAudioFormat === 'ogg_opus' ? 48000 : mode === 'audio-gen' && !audioGenerationRates.some(rate => rate === sampleRate)
    ? audioFormat === 'ogg_opus' ? 48000 : 24000
    : sampleRate;
  const audioBatchCount = mode === 'audio-gen' && !mediaTask ? audioOutputCount : 1;
  const audioBatchKey = JSON.stringify([audioGenerationInput, audioBatchCount, audioFormat, effectiveSampleRate, speed, pitch, volume]);
  const incompleteAudioBatch = audioBatch?.key === audioBatchKey && audioBatch.outputs.length < audioBatchCount ? audioBatch : null;
  const audioRemainingCount = audioBatchCount - (incompleteAudioBatch?.outputs.length ?? 0);
  const [language, setLanguage] = useState('auto');
  const [dialect, setDialect] = useState('mandarin');

  const [subtitle, setSubtitle] = useState(false);
  const [subtitleTimestamp, setSubtitleTimestamp] = useState(false);
  const [useCache, setUseCache] = useState(false);
  const [silenceSeg, setSilenceSeg] = useState(false);
  const [langDetect, setLangDetect] = useState(false);
  const [filterMd, setFilterMd] = useState(false);
  const [filterEmoji, setFilterEmoji] = useState(false);
  const [latex, setLatex] = useState(false);

  const [voiceInstruction, setVoiceInstruction] = useState('');
  const [activeTab, setActiveTab] = useState<'role1' | 'role2'>('role1');

  const categories = useMemo(() => {
    const cats = new Set(voices.map(v => v.category));
    for (const selectedCategory of [category, category2]) {
      if (selectedCategory !== '全部' && selectedCategory !== '我的收藏') cats.add(selectedCategory);
    }
    // 把"模拟真人"置顶（高优先级分类），其他按字母序
    const list = Array.from(cats);
    const priorityOrder = ['模拟真人', '角色动漫', '情感治愈', '短视频配音', '克隆', '设计', '其他'];
    list.sort((a, b) => {
      const ai = priorityOrder.indexOf(a);
      const bi = priorityOrder.indexOf(b);
      if (ai === -1 && bi === -1) return a.localeCompare(b);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
    return ['全部', '我的收藏', ...list];
  }, [voices, category, category2]);

  const filteredVoices = useMemo(() => {
    return voices.filter(v => {
      const matchSearch = v.name.toLowerCase().includes(search.toLowerCase()) ||
        v.speakerId.toLowerCase().includes(search.toLowerCase());
      const matchCategory = category === '全部' || category === '我的收藏'
        ? true
        : v.category === category;
      const matchFav = category === '我的收藏' ? favorites.has(v.speakerId) : true;
      return matchSearch && matchCategory && matchFav;
    });
  }, [voices, search, category, favorites]);

  const filteredVoices2 = useMemo(() => {
    return voices.filter(v => {
      const matchSearch = v.name.toLowerCase().includes(search2.toLowerCase()) ||
        v.speakerId.toLowerCase().includes(search2.toLowerCase());
      const matchCategory = category2 === '全部' || category2 === '我的收藏'
        ? true
        : v.category === category2;
      const matchCategoryFavorite = category2 === '我的收藏' ? favorites.has(v.speakerId) : true;
      let matchFilter = true;
      if (voiceFilter2 === 'favorites') matchFilter = favorites.has(v.speakerId);
      else if (voiceFilter2 === 'cloned') matchFilter = v.category === '克隆';
      else if (voiceFilter2 === 'designed') matchFilter = v.category === '设计';
      return matchSearch && matchCategory && matchCategoryFavorite && matchFilter;
    });
  }, [voices, search2, category2, voiceFilter2, favorites]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setOfficialLoading(true);
    setOfficialError('');
    void (async () => {
      try {
        const response = await fetch('/api/voice/list?page=1&limit=500', {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        const result = await response.json();
        if (!response.ok || result.success !== true || !Array.isArray(result.data?.voices)) throw new Error('VOICE_CATALOG_UNAVAILABLE');
        const official = result.data.voices.map((voice: Voice) => ({ ...voice, id: voice.speakerId, tags: voice.tags || [] }));
        if (active) setOfficialVoices(official);
      } catch {
        if (active) setOfficialError('官方音色暂时无法读取。');
      } finally {
        if (active) setOfficialLoading(false);
      }
    })();
    return () => { active = false; controller.abort(); };
  }, [officialReload]);

  useEffect(() => {
    if (!showSeedAudioCatalog) return;
    const controller = new AbortController();
    setArkCatalogLoading(true);
    setArkCatalogError('');
    void (async () => {
      try {
        const catalog = new URLSearchParams({ collection: ARK_SEED_AUDIO_MODEL, limit: '500' });
        const response = await fetch('/api/voice/list?' + catalog, {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        const result = await response.json();
        if (!response.ok || result.success !== true || !Array.isArray(result.data?.voices)) throw new Error('REFERENCE_CATALOG_UNAVAILABLE');
        if (!controller.signal.aborted) {
          setArkPresetVoices(result.data.voices.map((voice: Voice) => ({ ...voice, id: voice.speakerId, tags: voice.tags || [] })));
        }
      } catch {
        if (!controller.signal.aborted) setArkCatalogError('官方参考音色暂时无法读取。');
      } finally {
        if (!controller.signal.aborted) setArkCatalogLoading(false);
      }
    })();
    return () => controller.abort();
  }, [showSeedAudioCatalog, arkCatalogReload]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setUserVoicesLoading(true);
    setUserVoicesError('');
    void (async () => {
      try {
        const response = await fetch('/api/voice/user-voices', {
          headers: { Authorization: `Bearer ${identity.token}` }, cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        const result = await response.json();
        if (!response.ok || result.success !== true || !Array.isArray(result.voices)) throw new Error('USER_VOICE_CATALOG_UNAVAILABLE');
        if (active) {
          const personalVoices = result.voices as UserVoiceDto[];
          setUserVoices(personalVoices);
          const unavailable = new Set(personalVoices.filter(voice => voice.authorizationStatus === 'unavailable').map(voice => voice.speakerId));
          setSelectedVoice(current => current && unavailable.has(current.speakerId) ? null : current);
          setSelectedVoice2(current => current && unavailable.has(current.speakerId) ? null : current);
        }
      } catch {
        if (active) setUserVoicesError('我的定制音色暂时无法读取。');
      } finally {
        if (active) setUserVoicesLoading(false);
      }
    })();
    return () => { active = false; controller.abort(); };
  }, [identity.token, userVoicesReload]);

  useEffect(() => {
    if (!preloadSpeaker) { preloadHandledRef.current = null; return; }
    if (preloadHandledRef.current === preloadSpeaker) return;
    const voice = voices.find(item => item.speakerId === preloadSpeaker);
    if (voice) {
      preloadHandledRef.current = preloadSpeaker;
      setSelectedVoice(voice);
    }
  }, [preloadSpeaker, voices]);

  const catalogSources: VoiceCatalogSourceStatus[] = [
    { id: 'official', label: '官方音色', loading: officialLoading, error: officialError, onRetry: () => setOfficialReload(value => value + 1) },
    { id: 'user', label: '我的定制音色', loading: userVoicesLoading, error: userVoicesError, onRetry: () => setUserVoicesReload(value => value + 1) },
  ];

  const toggleFavorite = (speakerId:string) => { const voice=[...voices, ...advanced.tts3Voices, ...arkPresetVoices].find(v=>v.speakerId===speakerId); if(voice)void saveFavorite(voice); };

  const stopCurrentPreviewAudio = () => {
    const current = previewAudioRef.current;
    if (!current) return;
    current.pause();
    current.onended = null;
    current.onerror = null;
    if (current.src.startsWith('blob:')) URL.revokeObjectURL(current.src);
    current.src = '';
    previewAudioRef.current = null;
  };
  const stopVoicePreview = () => {
    previewSequenceRef.current += 1;
    stopCurrentPreviewAudio();
    setPreviewingSpeaker(null);
    setPreviewLoading(null);
  };

  // 点击音色播放或暂停，快速切换时取消旧结果。
  const handlePreviewVoice = async (speakerId: string, category: string) => {
    setPreviewError(null);
    const wasCurrent = previewingSpeaker === speakerId || previewLoading === speakerId;
    stopVoicePreview();
    if (wasCurrent) return;

    const ticket = ++previewSequenceRef.current;
    setPreviewLoading(speakerId);

    try {
      const demoUrl = advanced.tts3Voices.find(voice => voice.speakerId === speakerId)?.demoUrl;
      const { audioUrl } = demoUrl ? { audioUrl: demoUrl } : await loadPreview(speakerId, category);
      if (ticket !== previewSequenceRef.current) {
        if (audioUrl.startsWith('blob:')) URL.revokeObjectURL(audioUrl);
        return;
      }
      const audio = new Audio();
      let settled = false;

      audio.onended = () => {
        if (settled || ticket !== previewSequenceRef.current) return;
        settled = true;
        if (audio.src.startsWith('blob:')) URL.revokeObjectURL(audio.src);
        audio.src = '';
        setPreviewingSpeaker(null);
        previewAudioRef.current = null;
      };
      audio.onerror = () => {
        if (settled || ticket !== previewSequenceRef.current) return;
        settled = true;
        console.error('[Workspace Preview] audio.onerror:', { speakerId, src: audio.src.slice(0, 80), errorCode: audio.error?.code });
        if (audio.src.startsWith('blob:')) URL.revokeObjectURL(audio.src);
        audio.src = '';
        previewAudioRef.current = null;
        setPreviewingSpeaker(null);
        setPreviewError('音频加载失败，请稍后重试');
        setTimeout(() => setPreviewError(null), 3000);
      };

      previewAudioRef.current = audio;
      audio.src = audioUrl;
      audio.load();

      // 等待 canplaythrough 确保浏览器解码完成后再播放
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => resolve(), 10000);
        audio.oncanplaythrough = () => { clearTimeout(timeout); resolve(); };
        const origError = audio.onerror;
        audio.onerror = (e) => {
          clearTimeout(timeout);
          if (origError) origError.call(audio, e);
          reject(new Error('音频加载失败'));
        };
      });

      await audio.play();
      if (!settled && ticket === previewSequenceRef.current) {
        setPreviewingSpeaker(speakerId);
      }
    } catch (err: unknown) {
      if (ticket !== previewSequenceRef.current) return;
      stopCurrentPreviewAudio();
      setPreviewingSpeaker(null);
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[Workspace Preview] error:', { speakerId, error: msg, errorName: err instanceof Error ? err.name : 'Unknown' });
      if (msg.includes('API Key') || msg.includes('引擎') || msg.includes('配置')) {
        setPreviewError('试听服务暂时不可用，请稍后重试');
      } else if (msg.includes('429')) {
        setPreviewError('试听请求过于频繁，请稍后再试');
      } else if (msg.includes('not granted') || msg.includes('mismatch')) {
        setPreviewError('该音色暂不支持试听');
      } else if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setPreviewError('浏览器拦截了自动播放，请再次点击试听');
      } else {
        setPreviewError('试听加载失败，请稍后重试');
      }
      setTimeout(() => setPreviewError(null), 3000);
    } finally {
      if (ticket === previewSequenceRef.current) setPreviewLoading(null);
    }
  };

  // 组件卸载时清理音频
  useEffect(() => {
    return () => {
      previewSequenceRef.current += 1;
      const audio = previewAudioRef.current;
      if (!audio) return;
      audio.pause();
      if (audio.src.startsWith('blob:')) URL.revokeObjectURL(audio.src);
      audio.src = '';
      previewAudioRef.current = null;
    };
  }, []);

  // -------- 合成处理器：5个模式（对齐火山引擎官方 API）--------

  // 通用合成参数构造器（让5个模式共享参数配置）
  const buildBaseParams = () => ({
    model: quoteModel,
    speechRate: speed,
    pitchRate: pitch,
    loudnessRate: volume,
    format: resolvedAudioFormat,
    sampleRate: effectiveSampleRate,
    emotion,
    emotionIntensity,
    silenceFinal,
    language: isTts3 ? 'auto' : language,
    dialect,
    voiceInstruction: voiceInstruction || undefined,
    subtitle,
    subtitleTimestamp: isTts3 ? false : subtitleTimestamp,
    aigcTag: isTts3 ? false : aigcTag,
    useCache,
    silenceSeg,
    latex,
    langDetect,
    filterMd,
    filterEmoji,
  });

  // 单人模式：TTS流式合成
  const readVoiceResult = (data: Record<string, any>): VoiceResult => ({
      audioUrl: String(data.audioUrl || ''),
      artifacts: readVoiceArtifacts(data.artifacts),
      duration: Number(data.duration || 0),
      subtitles: data.subtitles,
      logId: data.logId,
      generationId: data.generationId,
      providerTaskId: data.providerTaskId,
      cost: Number(data.cost || 0),
      quotedCredits: Number(data.quotedCredits || 0),
      retailPrice: Number(data.retailPrice || 0),
      warnings: Array.isArray(data.warnings) ? data.warnings.map(String) : [],
      asset: data.asset || null,
  });
  const acceptVoiceResult = (data: Record<string, any>) => setResult(readVoiceResult(data));

  useEffect(() => {
    if (!pendingTask) return;
    setMode('audio-gen');
    setMediaMode(pendingTask);
  }, [pendingTask]);

  useEffect(() => {
    if (!mediaCompletion) return;
    if ('result' in mediaCompletion) {
      const completedTask = mediaCompletion.result.mediaTask;
      if (isArkAudioTask(completedTask)) {
        setMode('audio-gen');
        setMediaMode(completedTask);
      }
      acceptVoiceResult(mediaCompletion.result);
    }
    else setError(mediaCompletion.error);
    setHistoryRefreshRevision(value => value + 1);
  }, [mediaCompletion]);

  const restoreHistoryGeneration = (item: VoiceGeneration) => {
    preloadHandledRef.current = preloadSpeaker;
    if (item.status === 'success') {
      setResult({
        audioUrl: item.outputAudioUrl || '', duration: item.outputDuration || 0,
        generationId: item.id, cost: item.cost, artifacts: item.artifacts,
        asset: item.outputAssetId ? { id: item.outputAssetId, contentType: item.outputContentType, size: item.outputFileSize } : null,
      });
      setHistoryRestoreNotice('已读取历史结果，可继续试听或下载。');
      return;
    }

    if (!canLoadVoiceHistoryForRetry(item)) {
      setHistoryRestoreNotice(`${voiceHistoryRetryUnavailableReason(item)}；不会自动提交。`);
      return;
    }

    const retryTts3 = item.voiceModelId === TTS3_MODEL;
    if (retryTts3 && !tts3Available) {
      setHistoryRestoreNotice('TTS 3.0 当前无法重新合成，可先查看历史记录。');
      return;
    }
    setPreferredTtsModel(retryTts3 ? TTS3_MODEL : 'tts');
    const restoredVoice = (retryTts3 ? advanced.tts3Voices : voices).find(voice => (
      voice.name === item.voiceModelName
      || voice.speakerId === item.voiceModelName
      || voice.id === item.voiceModelName
    )) || null;
    setResult(null);
    const retryMode = (item.inputText?.length ?? 0) > (retryTts3 ? TTS3_MAX_TEXT : VOICE_SINGLE_TEXT_LIMIT) ? 'long-text' : 'single';
    setMode(retryMode);
    setModeTexts(previous => ({ ...previous, [retryMode]: item.inputText || '' }));
    if (retryTts3) setSelectedTts3Voice(restoredVoice);
    else setSelectedVoice(restoredVoice);
    const restoredSpeed = Number(item.speedRatio);
    if (Number.isFinite(restoredSpeed)) setSpeed(Math.min(100, Math.max(-50, restoredSpeed)));
    if (['mp3', 'wav', 'ogg_opus'].includes(item.outputFormat)) setAudioFormat(item.outputFormat as 'mp3' | 'wav' | 'ogg_opus');
    if (['', 'happy', 'sad', 'angry', 'surprised', 'neutral'].includes(item.emotion || '')) setEmotion(item.emotion || '');
    setError('');
    setHistoryRestoreNotice(restoredVoice
      ? '已载入失败记录的原文、音色和可确认参数；请核对当前价格后再点击合成，本次会创建新任务。'
      : '已载入失败记录的原文和可确认参数；原音色当前不在目录中，请重新选择音色并核对价格后再合成。');
    window.requestAnimationFrame(() => document.getElementById('voice-synthesis-editor')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const submitVoiceRequest = async (scope: string, payload: Record<string, unknown>, batchSlot?: number) => {
    setHistoryRestoreNotice('');
    if (!isModeAvailable(scope)) throw new Error('当前模式暂不可用，请选择其他模式');
    if (!quoteReady || !voiceQuote) throw new Error('请等待本次费用确认后再合成');
    const fingerprint = await buildClientRequestFingerprint(payload);
    const storageKey = workbenchUserStorageKey(`voice-workspace:${scope}${batchSlot === undefined ? '' : ':batch:' + batchSlot}`, identity.userId);
    const attempt = resolveBrowserClientAttempt({
      storageKey,
      fingerprint,
      prefix: `voice-${scope}`,
    });
    const trackedTask = scope === 'seed-audio' && isArkAudioTask(payload.mediaTask) ? payload.mediaTask : null;
    if (trackedTask) trackAttempt(attempt.clientRequestId, trackedTask);
    const res = await fetch('/api/voice/tts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': attempt.clientRequestId,
        ...authHeaders,
      },
      body: JSON.stringify({
        ...payload,
        client_request_id: attempt.clientRequestId,
        confirmed_voice_quote: voiceQuote.confirmation,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (isVoiceQuoteRejection(json.code)) {
      setVoiceQuote(null);
      setQuoteRetry(value => value + 1);
    }
    if (shouldReleaseVoiceAttempt(res, json)) {
      clearBrowserClientAttempt(storageKey, attempt.clientRequestId);
      if (trackedTask && (res.status !== 202 || !json.success)) untrackAttempt(attempt.clientRequestId);
    } else if (trackedTask && json.data?.upstreamSubmitted === false && !json.data?.requestId && res.status !== 409) {
      untrackAttempt(attempt.clientRequestId);
    }
    setHistoryRefreshRevision(value => value + 1);
    return { res, json };
  };

  const handleSynthesize = async () => {
    if (!currentVoice || !canonicalSingleInput) {
      setError('请先选择音色并输入文本');
      return;
    }
    if (!quoteReady) { setError('请等待本次费用确认后再合成'); return; }
    setSynthesizing(true);
    setError('');
    setResult(null);
    try {
      const { res, json } = await submitVoiceRequest('single', {
        ...(useSsml ? { ssml: canonicalSingleInput } : { text: canonicalSingleInput }),
        speaker: currentVoice.speakerId || currentVoice.id,
        ...buildBaseParams(),
      });
      if (!res.ok || !json.success) throw new Error(customerVoiceError(json.message, '合成暂未完成，请稍后重试'));
      const data = json.data || {};
      acceptVoiceResult(data);
    } catch (e: any) {
      setError(customerVoiceError(e?.message, '合成暂未完成，请稍后重试'));
    } finally {
      setSynthesizing(false);
    }
  };

  // 双人模式：双路TTS流式并发
  const handleDualSynthesize = async () => {
    if (!selectedVoice || !selectedVoice2 || !text.trim() || !text2.trim()) {
      setError('请为两个角色分别选择音色并输入台词');
      return;
    }
    setSynthesizing(true);
    setError('');
    setResult(null);
    try {
      const { res, json } = await submitVoiceRequest('dual', {
        mode: 'dual',
        text: text.trim(),
        text2: text2.trim(),
        speaker: selectedVoice.speakerId || selectedVoice.id,
        speaker2: selectedVoice2.speakerId || selectedVoice2.id,
        ...buildBaseParams(),
        ...dualModelOverride,
      });
      if (!res.ok || !json.success) throw new Error(customerVoiceError(json.message, '双人合成暂未完成，请稍后重试'));
      const data = json.data || {};
      acceptVoiceResult(data);
    } catch (e: any) {
      setError(customerVoiceError(e?.message, '双人合成暂未完成，请稍后重试'));
    } finally {
      setSynthesizing(false);
    }
  };

  const handleLongTextSynthesize = async () => {
    if (!currentVoice || !text.trim()) {
      setError('请先选择音色并输入长文本');
      return;
    }
    if (text.trim().length > VOICE_LONG_TEXT_LIMIT) {
      setError('长文配音单次最多 12,000 字符');
      return;
    }
    setSynthesizing(true);
    setError('');
    setResult(null);
    setLongTextStatus('processing');
    setLongTextAudioUrl(null);
    try {
      const { res, json } = await submitVoiceRequest('long-text', {
        mode: 'long-text',
        text: text.trim(),
        speaker: currentVoice.speakerId || currentVoice.id,
        ...buildBaseParams(),
      });
      if (!res.ok || !json.success) throw new Error(customerVoiceError(json.message, '长文本合成暂未完成，请稍后重试'));
      const data = json.data || {};
      setLongTextStatus('success');
      setLongTextAudioUrl(data.audioUrl);
      acceptVoiceResult(data);
    } catch (e: any) {
      setError(customerVoiceError(e?.message, '长文本合成暂未完成，请稍后重试'));
      setLongTextStatus('failed');
    } finally {
      setSynthesizing(false);
    }
  };

  // 混音模式：多音色混合
  const handleMixSynthesize = async () => {
    if (!text.trim()) {
      setError('请输入要混音合成的文本');
      return;
    }
    if (mixVoices.length < 2 || mixVoices.length > 3) {
      setError('混音支持 2–3 个音色，请先移除多余音色；现有选择已保留');
      return;
    }
    if (mixVoices.some(item => !item.voice || !(item.voice.speakerId || item.voice.id))) {
      setError('请为每个混音位置选择有效音色');
      return;
    }
    if (mixVoices.some(item => !MIX_VOICES.some(voice => voice.speakerId === (item.voice!.speakerId || item.voice!.id)))) {
      setError('现有混音音色选择已保留，请在下拉框选择官方支持 MIX 的 TTS 1.0 音色');
      return;
    }
    if (mixVoices.some(item => !Number.isFinite(item.factor) || item.factor <= 0 || item.factor > 1)
      || Math.abs(mixVoices.reduce((sum, item) => sum + item.factor, 0) - 1) > 0.000001) {
      setError('每个音色比例必须大于 0，且比例总和需要等于 1.00');
      return;
    }
    setSynthesizing(true);
    setError('');
    setResult(null);
    try {
      const { res, json } = await submitVoiceRequest('mix', {
        text: text.trim(),
        mixSpeakers: mixVoices.map((m) => ({
          speaker: m.voice!.speakerId || m.voice!.id,
          factor: m.factor,
        })),
        ...buildBaseParams(),
        model: 'seed-tts-1.0',
        speed,
        volume,
      });
      if (!res.ok || !json.success) throw new Error(customerVoiceError(json.message, '混音合成暂未完成，请稍后重试'));
      const data = json.data || {};
      acceptVoiceResult(data);
    } catch (e: any) {
      setError(customerVoiceError(e?.message, '混音合成暂未完成，请稍后重试'));
    } finally {
      setSynthesizing(false);
    }
  };

  // Seed Audio 1.5 音频生成。
  const handleAudioGen = async () => {
    if (!quoteInputsReady) {
      setError('请补齐当前音频任务的输入。');
      return;
    }
    setSynthesizing(true);
    setError('');
    const outputs = [...(incompleteAudioBatch?.outputs ?? [])];
    setResult(outputs.at(-1) ?? null);
    if (audioBatchCount > 1) setAudioBatch({ key: audioBatchKey, outputs: [...outputs] });
    else setAudioBatch(null);
    try {
      const payload = {
        ...audioGenerationInput,
        format: audioFormat,
        sampleRate: effectiveSampleRate,
        ...(!mediaTask ? { speechRate: speed, pitchRate: pitch, loudnessRate: volume } : {}),
      };
      for (let index = outputs.length; index < audioBatchCount; index += 1) {
        const { res, json } = await submitVoiceRequest('seed-audio', payload, audioBatchCount > 1 ? index : undefined);
        if (mediaTask && (res.status === 202 || res.status === 409 && json.data?.requestId)) return;
        if (!res.ok || !json.success) throw new Error(customerVoiceError(json.message, '音频生成暂未完成，请稍后重试'));
        const output = readVoiceResult(json.data || {});
        outputs.push(output);
        setResult(output);
        if (audioBatchCount > 1) setAudioBatch({ key: audioBatchKey, outputs: [...outputs] });
      }
    } catch (e: any) {
      setError(customerVoiceError(e?.message, '音频生成暂未完成，请稍后重试'));
    } finally {
      setSynthesizing(false);
    }
  };

  // One visible model selection owns the actual request branch. Selecting a
  // mode never submits; the explicit generate button remains the only submit.
  const handleSynthesisModelChange = (nextModel: VoiceWorkspaceModel) => {
    if (synthesizing || pendingMedia || arrangingAudioPrompt || loadingMediaTemplate.current) return;
    if (nextModel === 'tts' || nextModel === TTS3_MODEL) {
      if (nextModel === TTS3_MODEL && !tts3Available) return;
      if (nextModel === 'tts' && !enabledPricingModels?.includes('seed-tts-2.0')) return;
      setPreferredTtsModel(nextModel);
      setError('');
      setResult(null);
      setSearch('');
      setCategory('全部');
      if (mode !== 'long-text' && mode !== 'single') setMode('single');
      return;
    }
    if (mode === 'audio-gen' && !mediaTask) return;
    setMediaMode('describe');
    if (mode === 'audio-gen') {
      setError('');
      setResult(null);
    }
    handleSynthesisModeChange('audio-gen');
  };
  const handleSynthesisModeChange = (nextMode: typeof mode) => {
    if (synthesizing || pendingMedia || arrangingAudioPrompt || loadingMediaTemplate.current || nextMode === mode || (nextMode !== 'audio-gen' && !isModeAvailable(nextMode))) return;
    setResult(null);
    setHistoryRestoreNotice('');
    setError('');
    setMode(nextMode);
  };

  const basicVoiceControls = (
    <div data-voice-basic-controls role="group" aria-label="声音参数" className={`grid ${mode === 'mix' ? 'grid-cols-2' : 'grid-cols-3'}`}>
      <Slider label="语速" value={speed} onChange={setSpeed} min={-50} max={100} />
      {mode !== 'mix' && <Slider label="音调" value={pitch} onChange={setPitch} min={-12} max={12} />}
      <Slider label="音量" value={volume} onChange={setVolume} min={-50} max={100} />
    </div>
  );

  const tts3Categories = ['全部', '我的收藏', ...new Set(advanced.tts3Voices.flatMap(voice => voice.tags))];
  const tts3Search = search.trim().toLowerCase();
  const tts3Filtered = advanced.tts3Voices.filter(voice =>
    (category === '全部' || (category === '我的收藏' ? favorites.has(voice.speakerId) : voice.tags.includes(category)))
    && [voice.name, voice.speakerId, voice.description].some(value => value.toLowerCase().includes(tts3Search)));
  const primaryVoicePicker = {
    categories: isTts3 ? tts3Categories : categories,
    filtered: isTts3 ? tts3Filtered : filteredVoices,
    selected: currentVoice,
    onSelect: isTts3 ? setSelectedTts3Voice : selectPrimaryVoice,
    catalogSources: isTts3 ? [] : catalogSources,
  };
  const taskOptions = [
    { id: 'single', label: '普通文字配音', icon: Mic2 },
    { id: 'long-text', label: '长文配音', icon: FileText },
    { id: 'dual', label: '双人对话', icon: MessagesSquare },
  ] as const;
  const ttsTaskLabel = isTts3 ? 'Doubao-TTS 3.0' : usesIclModel ? 'ICL 2.0 · 已授权音色' : 'Doubao-TTS 2.0 · ' + MODEL_VERSION_LABELS[defaultQuoteModel];
  const taskGuide = {
    'audio-gen': ['Seed Audio 1.5', ''],
    single: [ttsTaskLabel, '在左侧选择音色，在右侧粘贴要读的文案。'],
    'long-text': [ttsTaskLabel, '适合长旁白、有声书与完整讲稿。最多 12,000 字符，分段合成后交付一份音频。'],
    dual: ['语音合成', '为两个角色分别选择音色并输入台词。'],
    mix: ['TTS 1.0', '混合 2 至 3 种受支持的音色，再用混合音色朗读一段文字。'],
  }[mode];
  const selectArkVoice = (speakerId: string) => {
    if (synthesizing || pendingMedia || arrangingAudioPrompt || loadingMediaTemplate.current) return;
    if (editorScene) {
      const speakerIds = [...editorScene.speakerIds];
      speakerIds[sceneReferenceIndex] = speakerId;
      setAppliedScene({ ...editorScene, speakerIds });
    } else {
      setArkSpeakerId(speakerId);
    }
    setArkVoiceSource('preset');
    setError('');
  };
  const applySceneTemplate = (scene: VoiceAudioScene) => {
    if (synthesizing || pendingMedia || arrangingAudioPrompt || loadingMediaTemplate.current) return;
    if (audioGenText.trim() && audioGenText !== scene.prompt && !window.confirm('用「' + scene.title + '」替换当前完整提示词？')) return;
    setMediaMode('describe');
    setAppliedScene({ id: scene.id, title: scene.title, speakerIds: [...scene.speakerIds] });
    setSceneReferenceIndex(0);
    setNarrationVoiceSource(scene.referenceAudio ? 'reference' : scene.speakerIds.length ? 'preset' : 'prompt');
    setAudioPromptStatus('');
    setAudioPromptError('');
    setAudioGenText(scene.prompt);
    setAudioInputMode('raw');
    setError('');
    requestAnimationFrame(() => {
      const editor = document.getElementById('voice-audio-prompt') as HTMLTextAreaElement | null;
      editor?.scrollIntoView({ block: 'center' });
      editor?.focus({ preventScroll: true });
      editor?.setSelectionRange(0, 0);
    });
  };
  const applyMediaTemplate = async (template: VoiceMediaTemplate) => {
    if (synthesizing || pendingMedia || arrangingAudioPrompt || loadingMediaTemplate.current) return;
    const draft = mediaTexts[template.mode]?.trim();
    if (template.prompt && draft && draft !== template.prompt && !window.confirm('用「' + template.title + '」替换此任务的提示词？')) return;
    const previousSource = mediaSources[template.mode];
    const sourcePath = template.sourceFile ? seedAudioPreviewDirectory + template.sourceFile : undefined;
    const subtitlePath = template.subtitleFile ? seedAudioPreviewDirectory + template.subtitleFile : undefined;
    const useSample = sourcePath && (!previousSource || previousSource.templateFile);
    const loadSample = useSample && previousSource?.templateFile !== sourcePath;
    const loadSubtitle = useSample && subtitlePath && (!dubbingSubtitle || dubbingSubtitle.templateFile)
      && dubbingSubtitle?.templateFile !== subtitlePath;
    const referenceFiles = template.mode === 'video-voiceover' ? template.referenceFiles ?? [] : [];
    const loadReferences = referenceFiles.some((reference, index) => videoVoiceLinks[index]?.templateFile !== seedAudioPreviewDirectory + reference.file);
    setAppliedMediaTemplates(previous => ({ ...previous, [template.mode]: template }));
    if (template.prompt) setMediaTexts(previous => ({ ...previous, [template.mode]: template.prompt }));
    if (template.mode === 'video-voiceover') {
      setVideoVoiceSource(referenceFiles.length ? 'reference' : 'prompt');
      if (loadReferences || !referenceFiles.length) setVideoVoiceLinks([]);
    }
    if (template.language) setMediaLanguage(template.language);
    if (template.subtitle !== undefined) setDubbingBySubtitle(template.subtitle);
    if (template.mode === 'video-translation' && dubbingSubtitle?.templateFile && dubbingSubtitle.templateFile !== subtitlePath) {
      setDubbingSubtitle(undefined);
    }
    if (loadSample) setMediaSources(previous => ({ ...previous, [template.mode]: undefined }));
    setMediaMode(template.mode);
    setResult(null);
    setError('');
    requestAnimationFrame(() => {
      document.getElementById('voice-synthesis-editor')?.scrollIntoView({ block: 'start' });
      document.getElementById('voice-audio-prompt')?.focus({ preventScroll: true });
    });
    if (!identity.token || !advanced.modelIds.includes(ARK_AUDIO_TASKS[template.mode].modelId) || (!loadSample && !loadSubtitle && !loadReferences)) return;
    loadingMediaTemplate.current = true;
    setLoadingTemplateSource(true);
    try {
      if (loadSample && sourcePath) {
        const source = await uploadVoiceMedia(template.mode, identity.token, sourcePath, 'media');
        setMediaSources(previous => ({ ...previous, [template.mode]: source }));
      }
      if (loadSubtitle && subtitlePath) {
        const subtitle = await uploadVoiceMedia(template.mode, identity.token, subtitlePath, 'subtitle');
        setDubbingSubtitle(subtitle);
      }
      if (loadReferences) {
        const references: AudioGenReference[] = [];
        for (const reference of referenceFiles) {
          const templateFile = seedAudioPreviewDirectory + reference.file;
          const response = await fetch(templateFile, { signal: AbortSignal.timeout(15_000) });
          if (!response.ok) throw new Error('模板参考音频暂时无法读取，请重试。');
          const audio = await response.blob();
          const body = new FormData();
          body.set('file', new File([audio], reference.file, { type: reference.file.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg' }));
          body.set('name', template.title + ' · ' + reference.name);
          const uploaded = await fetch('/api/voice/upload?purpose=seed-audio', {
            method: 'POST', headers: authHeaders, body, signal: AbortSignal.timeout(60_000),
          });
          const reply = await uploaded.json();
          if (!uploaded.ok || !reply.success || !reply.voice?.id || !reply.voice?.url) throw new Error(reply.error || '模板参考音频载入失败，请重试。');
          references.push({ assetId: String(reply.voice.id), url: String(reply.voice.url), name: String(reply.voice.name), source: 'upload', templateFile });
        }
        setVideoVoiceLinks(references);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '模板素材暂时无法载入，请重试。');
    } finally {
      loadingMediaTemplate.current = false;
      setLoadingTemplateSource(false);
    }
  };
  const arrangeAudioPrompt = async () => {
    const script = (guidedNarration ? narration : audioGenText).trim();
    if (arrangingAudioPrompt || !script || script.length > SPEECH_WAND_INPUT_LIMIT) return;
    if (guidedNarration && audioGenText.trim() && !window.confirm('用这次优化结果更新完整提示词？原文案仍可返回查看。')) return;
    const source = !guidedNarration && (editorScene || isStructuredSpeechPrompt(script)) ? 'prompt' : 'draft';
    const input = { script, direction: guidedNarration ? audioDirection : '', hasReferenceVoice: audioGenReferences.length > 0,
      referenceCount: audioGenReferences.length, layout: speechLayout, source } as const;
    const storageKey = workbenchUserStorageKey('voice-workspace:speech-direction', identity.userId);
    setAudioPromptError('');
    setAudioPromptStatus('');
    setArrangingAudioPrompt(true);
    try {
      const attempt = resolveBrowserClientAttempt({
        storageKey, fingerprint: await buildClientRequestFingerprint(input), prefix: 'voice-speech-direction',
      });
      const response = await fetch('/api/tools/creative-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        signal: AbortSignal.timeout(120000),
        body: JSON.stringify({ operation: 'speech-direction', clientRequestId: attempt.clientRequestId, input }),
      });
      const reply = await response.json();
      if (response.status < 500 && response.status !== 409) clearBrowserClientAttempt(storageKey, attempt.clientRequestId);
      if (!response.ok || !reply.ok) throw new Error(reply.error || '提示词编排暂未完成，已保留原稿。');
      const { prompt: draft, layout, inferred, planner } = reply.result ?? {};
      if (typeof draft !== 'string' || !draft.trim()) throw new Error('模型未返回可用提示词，原稿已保留。');
      if (draft.length > maxAudioPromptLength) throw new Error('编排结果超出 10,000 字符，请先缩短声音要求。');
      if (source === 'draft') {
        setAppliedScene(null);
        setSceneReferenceIndex(0);
        if (arkVoiceSource === 'preset' && !input.referenceCount) setArkVoiceSource('prompt');
      }
      setAudioGenText(draft);
      setAudioInputMode('raw');
      setAudioPromptStatus(planner === 'basic' ? '文字模型返回格式异常，已用基础规则整理，原稿仍可查看。'
        : layout === 'existing' ? '已优化表演说明，原提示词和音色引用已保留。'
        : layout === 'dual' ? inferred ? '已按文案顺序分配两位说话人，可逐段核对台词。'
          : '已整理为双人对话，可逐段核对说话人和台词。'
        : '已整理为单人口播，可核对原台词和声音要求。');
      requestAnimationFrame(() => document.getElementById('voice-audio-prompt')?.focus());
    } catch (error) {
      setAudioPromptError(error instanceof Error && error.name !== 'TimeoutError' ? error.message : '提示词编排超时，原稿已保留，可重试。');
    } finally {
      setArrangingAudioPrompt(false);
    }
  };
  const clearSceneTemplate = () => {
    if (!editorScene || !window.confirm('清空当前场景提示词和模板音色？')) return;
    setAppliedScene(null);
    setAudioPromptStatus('');
    setAudioPromptError('');
    setSceneReferenceIndex(0);
    setAudioGenText('');
    setArkVoiceSource('prompt');
    setError('');
  };

  const synthesisActions = (
          <div data-voice-output-region className="vs-synthesis-actions">
            <div className="vs-action-status">
            {mode === 'dual' && selectedVoice && selectedVoice2 && <p className="text-xs text-[var(--vs-text-secondary)]">
              角色一 {firstRoleUsesIcl ? '已有授权音色（ICL 2.0）' : MODEL_VERSION_LABELS[defaultQuoteModel]}
              {' · '}角色二 {secondRoleUsesIcl ? '已有授权音色（ICL 2.0）' : MODEL_VERSION_LABELS[defaultQuoteModel]}
            </p>}
            <div id="voice-synthesis-fee" data-voice-fee-state={pricingError ? 'model-error' : enabledPricingModels === null ? 'model-loading' : !isModeAvailable(mode) ? 'mode-unavailable' : !quoteInputsReady ? 'incomplete' : quoteError ? 'quote-error' : !quoteReady ? 'quoting' : 'ready'} aria-live="polite">
              {pricingError ? <span role="alert">模型信息暂时无法读取，恢复后再核算本次费用。 <button type="button" className="text-[var(--vs-primary)] underline" onClick={() => setPricingReload(value => value + 1)}>重新读取模型</button></span>
                : enabledPricingModels === null ? '正在读取可用模型，读取后核算本次费用…'
                : !isModeAvailable(mode) ? (mode === 'audio-gen' ? 'Seed Audio 1.5 尚未启用计价。' : '当前模式暂不可用，暂不核算费用；已填写的文案和音色会保留。')
                : loadingTemplateSource ? '正在载入模板素材…'
                : !quoteInputsReady ? `请${missingInputs.join('并')}。` : quoteError ? <span role="alert">{quoteError} <button type="button" className="underline" onClick={() => setQuoteRetry(value => value + 1)}>重新读取费用</button></span> : !quoteReady ? '正在核算本次费用…' : <><strong className="text-[var(--vs-text)]">{`${voiceQuote!.reservationSeconds ? '本次预留' : '本次预计'} ${voiceQuote!.credits * audioRemainingCount} 积分（¥${(voiceQuote!.retailPrice * audioRemainingCount).toFixed(2)}）`}</strong><p>{voiceQuote!.reservationSeconds ? `${audioBatchCount > 1 ? '待生成 ' + audioRemainingCount + ' 份，每份' : '先'}按最长 ${voiceQuote!.reservationSeconds} 秒预留积分，完成后按原始生成时长结算，多余积分自动退回。` : mode === 'dual' ? '按两个角色各自的文案计费，失败角色费用自动退回。' : '按本次文案计费，合成失败自动退回积分。'}</p></>}
            </div>
              {pendingMedia && <p role="status">音频任务正在处理。刷新后仍可在生成历史查看。</p>}
              {synthesizing && audioBatchCount > 1 && <p role="status">已生成 {audioBatch?.outputs.length ?? 0} / {audioBatchCount} 份</p>}
              {error && !pendingMedia && <p className="vs-action-error" role="alert">{error}</p>}
              {result && <a className="vs-result-link" href="#voice-synthesis-result">查看合成结果</a>}
            </div>
              <button
                type="button"
                className="vs-synthesis-submit"
                aria-describedby="voice-synthesis-fee"
                aria-busy={synthesizing || Boolean(pendingMedia)}
                onClick={
                  mode === 'single' ? handleSynthesize :
                  mode === 'dual' ? handleDualSynthesize :
                  mode === 'long-text' ? handleLongTextSynthesize :
                  mode === 'mix' ? handleMixSynthesize :
                  handleAudioGen
                }
                disabled={synthesizing || arrangingAudioPrompt || Boolean(pendingMedia) || !quoteReady || !isModeAvailable(mode) || (!currentVoice && mode !== 'mix' && mode !== 'audio-gen') || (mode === 'audio-gen' && !quoteInputsReady)}
              >
                {synthesizing || pendingMedia
                  ? <LoaderCircle size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  : <Play size={18} fill="currentColor" aria-hidden="true" />}
                {pendingMedia ? '后台处理中…' : synthesizing ? '正在提交…' : mode === 'audio-gen' && mediaTask ? '开始' + mediaTask.label :
                  incompleteAudioBatch?.outputs.length ? '继续生成剩余音频' : SYNTHESIS_ACTION_LABELS[mode]}
              </button>
            </div>
  );

  // -------- 主渲染 --------

  return (
    <div data-voice-workspace="synthesis" data-synthesis-mode={mode} data-seed-narration={(mode === 'audio-gen' && isNarrationComposer) || undefined}
      data-seed-reference-layout={showSeedAudioCatalog || undefined}
      className="secondary-workbench voice-studio-root bg-[var(--vs-bg)] text-[var(--vs-text)]">
      <ReferenceAudioChargeConfirm
        open={showAudioGenChargeConfirm}
        priceLabel={referenceAudioGate.priceLabel}
        busy={extractingAudio}
        onCancel={() => setShowAudioGenChargeConfirm(false)}
        onConfirm={() => void addAudioGenLink()}
      />
      <div className="vs-page-container">
        <div data-voice-workspace-intro className="vs-page-intro">
          <div className="vs-page-hero">
            <h1 className="vs-page-title">语音合成工作台</h1>
            <VoiceWorkspaceModelMenu
              value={mode === 'audio-gen' ? ARK_SEED_AUDIO_MODEL : isTts3 ? TTS3_MODEL : 'tts'}
              mixing={mode === 'mix'}
              busy={synthesizing || Boolean(pendingMedia)}
              ttsAvailable={enabledPricingModels?.includes('seed-tts-2.0') === true}
              tts3Available={tts3Available}
              onChange={handleSynthesisModelChange}
            />
          </div>
          <div className="vs-workspace-usage">
            <VoiceWorkspaceUsage key={identity.userId} token={auth?.token} refreshKey={`${result?.generationId ?? ''}:${historyRefreshRevision}`} />
          </div>
          <div className="vs-history-flyout" title="生成历史">
            <span className="vs-history-flyout-icon" aria-hidden="true"><History /></span>
            <VoiceGenerationHistory token={auth?.token} refreshKey={`${result?.generationId || ''}:${historyRefreshRevision}`} onRestore={restoreHistoryGeneration} />
          </div>
        </div>

        {historyRestoreNotice && (
          <p role="status" data-history-restore-notice className="mb-4 rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-4 py-3 text-sm text-cyan-200">
            {historyRestoreNotice}
          </p>
        )}

        <div className="vs-pricing-status mb-3 flex min-h-5 items-center text-sm">
          {pricingError && <p role="alert">{pricingError} <button type="button" className="underline" onClick={() => setPricingReload(value => value + 1)}>重新读取</button></p>}
          {!pricingError && enabledPricingModels === null && <p role="status">正在读取可用模型…</p>}
          {preloadSpeaker && userVoices.some(voice => voice.speakerId === preloadSpeaker && voice.authorizationStatus === 'unavailable')
            && <p role="status">该定制音色的授权不可用，请选择其他音色。</p>}
          {userVoices.some(voice => voice.authorizationStatus === 'unknown')
            && <p role="status">部分定制音色的授权状态暂时无法核对。</p>}
          {enabledPricingModels !== null && !isModeAvailable(mode) && <p role="status">当前模式暂不可用，请选择其他模式；已有历史仍可查看。</p>}
        </div>
        <div className="vs-task-header">
        <div className="vs-voice-task-switcher">
          <div data-voice-mode-picker className="vs-task-options" role="group" aria-label="语音任务">
            {taskOptions.map(({ id, label, icon: Icon }) => (
              <button type="button" key={id} aria-pressed={mode === id}
                disabled={synthesizing || Boolean(pendingMedia) || !isModeAvailable(id)}
                onClick={() => handleSynthesisModeChange(id)}>
                <Icon size={16} aria-hidden="true" />{label}
              </button>
            ))}
          </div>
        </div>
        <div className="vs-task-intro">
          {mode === 'audio-gen' && <h2>{mediaTask ? mediaTask.label : '描述式音频'}</h2>}
          <p><strong>{taskGuide[0]}</strong>{!(mode === 'audio-gen' && mediaMode === 'describe') && <span>{mode === 'audio-gen' && mediaMode === 'video-voiceover' ? '上传已有视频，写出台词、人物表演和场景音要求。'
            : mode === 'audio-gen' && mediaMode === 'video-translation' ? '上传有原声的视频，可自动翻译或按已译字幕配音。'
            : mode === 'audio-gen' && mediaMode === 'audio-separation' ? '上传一段混音，说明每条音轨要保留什么声音。' : taskGuide[1]}</span>}</p>
        </div>
        <VoiceStudioArtwork variant={mode === 'dual' ? 'imitation' : 'synthesis'} />
        </div>
        <div id="voice-synthesis-editor" data-voice-editor className="vs-synthesis-editor grid scroll-mt-6 grid-cols-1 gap-4">
          <aside id="voice-audio-configuration" data-voice-configuration className="vs-configuration-panel"
            hidden={mode === 'audio-gen' && !usesReferenceTools}>
          {mode === 'audio-gen' && usesReferenceTools && (
            <>
              <div className="vs-compact-controls vs-audio-voice-setting">
                <span id="vs-ark-voice-label" className="vs-control-label">音色来源</span>
                <div role="group" aria-labelledby="vs-ark-voice-label" className="vs-mode-options vs-voice-source-options">
                  {([
                    ['prompt', '按描述配音'],
                    ['preset', '官方音色'],
                    ['reference', '参考音频'],
                  ] as const).map(([source, label]) => (
                    <button
                      key={source}
                      type="button"
                      className="vs-mode-option"
                      aria-pressed={arkVoiceSource === source}
                      disabled={synthesizing || Boolean(pendingMedia)}
                      onClick={() => { setArkVoiceSource(source); setError(''); }}
                    >{label}</button>
                  ))}
                </div>
                {arkVoiceSource === 'prompt' && <p>{isNarrationComposer
                  ? '模型按提示词为角色配音。选择官方音色可为下一次生成添加引用。'
                  : '在提示词里指定声线、口音和语气。'}</p>}
                {arkVoiceSource === 'preset' && isNarrationComposer && <p>{editorScene
                  ? (activeSpeakerIds.length
                    ? '点选音色会替换下一次生成的 @音频' + (sceneReferenceIndex + 1) + '。可在编辑器选择要更换的引用。'
                    : '选择下方音色，为下一次生成添加 @音频1。')
                  : arkPresetVoice ? '已绑定为 @音频1。填写口播文案即可生成。' : '选择下方音色，工作台会把它写进生成要求。'}</p>}
                {useAudioGenReference && <p><button type="button" disabled={synthesizing || uploadingAudio || extractingAudio || Boolean(pendingMedia)}
                  onClick={() => fileInputRef.current?.click()}>上传参考音频（MP3 或 WAV）</button></p>}
              </div>
              {(isNarrationComposer || arkVoiceSource === 'preset') && <VoicePickerCard
                title="官方参考音色库"
                icon={<Music2 className="h-5 w-5" />}
                searchVal={arkSearch}
                onSearch={setArkSearch}
                catVal={arkCategory}
                onCat={setArkCategory}
                categories={arkCategories}
                filtered={filteredArkVoices}
                selected={arkVoiceSource === 'preset' ? arkPresetVoice ?? null : null}
                onSelect={voice => selectArkVoice(voice.speakerId)}
                favorites={favorites}
                onToggleFavorite={toggleFavorite}
                onPreview={handlePreviewVoice}
                previewingSpeaker={previewingSpeaker}
                previewLoading={previewLoading}
                previewError={previewError}
                catalogSources={[{ id: 'official', label: '官方参考音色', loading: arkCatalogLoading,
                  error: arkCatalogError, onRetry: () => setArkCatalogReload(value => value + 1) }]}
                totalCount={arkCatalogLoading || arkCatalogError ? undefined : arkPresetVoices.length}
                h="vs-voice-catalog vs-ark-voice-catalog"
              />}
            </>
          )}
          {(mode !== 'audio-gen' || !mediaTask) && (
            <div className="vs-compact-controls">
              <div className="vs-basic-section">{basicVoiceControls}</div>
            </div>
          )}

          {/* 主要输入：音色选择 */}
          {mode === 'single' && (
            <VoicePickerCard
              title="选择音色"
              icon={<Music2 className="h-5 w-5" />}
              searchVal={search}
              onSearch={setSearch}
              catVal={category}
              onCat={setCategory}
              {...primaryVoicePicker}
              favorites={favorites}
              onToggleFavorite={toggleFavorite}
              onPreview={handlePreviewVoice}
              previewingSpeaker={previewingSpeaker}
              previewLoading={previewLoading}
              previewError={previewError}
              h="vs-voice-catalog"
            />
          )}
          {mode === 'dual' && (
            <div className="vs-dual-catalogs flex flex-col gap-3 min-h-0">
              <VoicePickerCard
                title="角色一 音色"
                icon={<Mic2 className="h-5 w-5" />}
                searchVal={search}
                onSearch={setSearch}
                catVal={category}
                onCat={setCategory}
                categories={categories}
                filtered={filteredVoices}
                selected={selectedVoice}
                onSelect={selectPrimaryVoice}
                favorites={favorites}
                onToggleFavorite={toggleFavorite}
                onPreview={handlePreviewVoice}
                previewingSpeaker={previewingSpeaker}
                previewLoading={previewLoading}
                previewError={previewError}
                catalogSources={catalogSources}
                h="vs-voice-catalog"
              />
              <VoicePickerCard
                title="角色二 音色"
                icon={<AudioLines className="h-5 w-5" />}
                searchVal={search2}
                onSearch={setSearch2}
                catVal={category2}
                onCat={setCategory2}
                categories={categories}
                filtered={filteredVoices2}
                selected={selectedVoice2}
                onSelect={setSelectedVoice2}
                favorites={favorites}
                onToggleFavorite={toggleFavorite}
                onPreview={handlePreviewVoice}
                previewingSpeaker={previewingSpeaker}
                previewLoading={previewLoading}
                previewError={previewError}
                catalogSources={catalogSources}
                h="vs-voice-catalog"
              />
            </div>
          )}
          {mode === 'long-text' && (
            <VoicePickerCard
              title="选择音色"
              icon={<Music2 className="h-5 w-5" />}
              searchVal={search}
              onSearch={setSearch}
              catVal={category}
              onCat={setCategory}
              {...primaryVoicePicker}
              favorites={favorites}
              onToggleFavorite={toggleFavorite}
              onPreview={handlePreviewVoice}
              previewingSpeaker={previewingSpeaker}
              previewLoading={previewLoading}
              previewError={previewError}
              h="vs-voice-catalog"
            />
          )}
          </aside>
          <div className="vs-writing-column flex flex-col gap-4 min-w-0">
          {/* 主要输入：合成文案与参考音频 */}
          <div className="vs-compose-panel">
          <div className="vs-composition-inputs">
            {/* 单人模式文本输入 */}
            {mode === 'single' && (
              <TextInputCard
                title="口播文案"
                icon={<PencilLine className="h-5 w-5" />}
                value={useSsml ? ssml : text}
                onChange={useSsml ? setSsml : setText}
                maxLen={isTts3 ? TTS3_MAX_TEXT : VOICE_SINGLE_TEXT_LIMIT}
                h="h-[400px]"
                placeholder={useSsml ? '<speak>输入 SSML 内容...</speak>' : '粘贴要逐字读出的文案。'}
              ></TextInputCard>
            )}

            {/* 双人模式文本输入 */}
            {mode === 'dual' && (
              <div className="flex flex-col gap-4 flex-1 min-h-0">
                <TextInputCard
                  title="角色一 台词"
                  icon={<Mic2 className="h-5 w-5" />}
                  value={text}
                  onChange={setText}
                  maxLen={5000}
                  h="flex-1 min-h-0"
                  placeholder="输入角色一的台词..."
                ></TextInputCard>
                <TextInputCard
                  title="角色二 台词"
                  icon={<AudioLines className="h-5 w-5" />}
                  value={text2}
                  onChange={setText2}
                  maxLen={5000}
                  h="flex-1 min-h-0"
                  placeholder="输入角色二的台词..."
                >
                  <div className="flex gap-2 flex-wrap">
                    {DUAL_SAMPLE_TEXTS.map(s => (
                      <button
                        key={s.label}
                        data-workbench-action="secondary"
                        className="px-3 py-1.5 text-xs rounded-lg bg-[var(--vs-surface)] border border-[var(--vs-border)] text-[var(--vs-text-secondary)] hover:text-[var(--vs-text)] transition-all"
                        onClick={() => { setText(s.text1); setText2(s.text2); }}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </TextInputCard>
              </div>
            )}

            {/* 长文本同步输入 */}
            {mode === 'long-text' && (
              <TextInputCard
                title="长文正文"
                icon={<FileText className="h-5 w-5" />}
                value={text}
                onChange={setText}
                maxLen={VOICE_LONG_TEXT_LIMIT}
                h="h-[400px]"
                placeholder="粘贴有声书、长旁白或完整讲稿。单次最多 12,000 字符，系统分段处理并交付一份音频。"
              ></TextInputCard>
            )}

            {/* 混音合成配置 + 文本输入 */}
            {mode === 'mix' && (
              <div className="flex flex-col gap-5 flex-1 min-h-0">
                <div className="bg-[var(--vs-card)] border border-[var(--vs-border)] rounded-2xl overflow-hidden">
                  <div className="px-5 py-3 flex items-center gap-2 border-b border-[var(--vs-border)]">
                    <Music2 className="h-5 w-5" />
                    <span className="font-medium text-[var(--vs-text)]">混音音色配置</span>
                    <span className="text-xs text-[var(--vs-text-secondary)]">2–3 个音色 · 比例之和 = 1.00（仅 TTS 1.0）</span>
                  </div>
                  <div className="p-5 space-y-4">
                    {mixVoices.length > 3 && <p role="alert" className="text-sm text-amber-400">旧配置包含超过 3 个音色，已完整保留。请手动移除多余音色，并重新确认比例。</p>}
                    <div className="grid grid-cols-2 gap-3">
                      {mixVoices.map((m, idx) => (
                        <div
                          key={idx}
                          className="bg-[var(--vs-surface)]/50 border border-[var(--vs-border)]/60 rounded-xl px-4 py-2.5 h-[100px] flex flex-col gap-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold text-[var(--vs-primary)]">
                              音色 {idx + 1}
                            </span>
                            {mixVoices.length > 2 && <button type="button" aria-label={`移除混音音色 ${idx + 1}`} disabled={synthesizing} onClick={() => setMixVoices(prev => prev.filter((_, index) => index !== idx))} className="text-xs text-[var(--vs-text-secondary)]">移除</button>}
                          </div>
                          <select
                            aria-label={`混音音色 ${idx + 1}`}
                            disabled={synthesizing}
                            className="w-full px-3 py-1.5 rounded-md bg-[var(--vs-surface)] border border-[var(--vs-border)] text-[var(--vs-text)] text-sm focus:outline-none"
                            value={m.voice?.id || ''}
                            onChange={e => {
                              const v = MIX_VOICES.find(x => x.id === e.target.value) || null;
                              setMixVoices(prev => prev.map((x, i) => i === idx ? { ...x, voice: v } : x));
                            }}
                          >
                            <option value="">— 选择音色 —</option>
                            {m.voice && !MIX_VOICES.some(v => v.id === m.voice!.id) && <option value={m.voice.id} disabled>{m.voice.name}（原选择，请重新确认 MIX 支持）</option>}
                            {MIX_VOICES.map(v => (
                              <option key={v.id} value={v.id}>{v.name}</option>
                            ))}
                          </select>
                          <div className="flex items-center gap-2 mt-auto">
                            <span className="text-xs text-[var(--vs-text-secondary)] shrink-0">比例</span>
                            <input
                              type="range"
                              aria-label={`混音音色 ${idx + 1} 比例`}
                              disabled={synthesizing}
                              className="flex-1 accent-[var(--vs-primary)]"
                              min={0} max={1} step={0.05}
                              value={m.factor}
                              onChange={e => {
                                setMixVoices(prev => prev.map((x, i) => i === idx ? { ...x, factor: parseFloat(e.target.value) } : x));
                              }}
                            />
                            <span className="text-sm font-medium text-[var(--vs-primary)] w-10 text-right shrink-0">
                              {(m.factor * 100).toFixed(0)}%
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                    {mixVoices.length < 3 && <button type="button" data-workbench-action="secondary" disabled={synthesizing} onClick={() => setMixVoices(prev => prev.length < 3 ? [...prev, { voice: null, factor: 0 }] : prev)} className="text-sm text-[var(--vs-primary)]">添加第三个音色</button>}
                    <div className="flex items-center justify-end pt-1">
                      <div className="text-sm">
                        比例总和：
                        <span className={Math.abs(mixVoices.reduce((s, x) => s + x.factor, 0) - 1) <= 0.000001 ? 'text-emerald-400' : 'text-rose-400'}>
                          {mixVoices.reduce((s, x) => s + x.factor, 0).toFixed(2)} / 1.00
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <TextInputCard
                  title="输入文本"
                  icon={<PencilLine className="h-5 w-5" />}
                  value={text}
                  onChange={setText}
                  maxLen={5000}
                  h="flex-1 min-h-[160px]"
                  placeholder="输入要混音合成的文本内容..."
                ></TextInputCard>
              </div>
            )}

            {/* 音频生成模式 */}
            {mode === 'audio-gen' && (
              <div className="vs-audio-editor-body">
                <VoiceMediaTaskSwitcher mode={mediaMode} busy={synthesizing || arrangingAudioPrompt || Boolean(pendingMedia) || loadingTemplateSource}
                  setMode={next => { setMediaMode(next); setError(''); setResult(null); }} />
                {mediaTask && appliedMediaTemplates[mediaMode] && <div className="vs-audio-scene-applied" aria-live="polite">
                  <span>已套用 <strong>{appliedMediaTemplates[mediaMode].title}</strong></span>
                  <a href="#voice-audio-showcase">声音场景模板</a>
                </div>}
                {mediaTask && mediaMode !== 'describe' && <VoiceMediaInput key={mediaMode} task={mediaMode} token={identity.token}
                  source={mediaSource} onSource={source => setMediaSources(previous => ({ ...previous, [mediaMode]: source }))}
                  available={isModeAvailable(mode)}
                  exampleSource={appliedMediaTemplates[mediaMode]?.sourceFile ? seedAudioPreviewDirectory + appliedMediaTemplates[mediaMode].sourceFile : undefined}
                  exampleSubtitle={appliedMediaTemplates[mediaMode]?.subtitleFile ? seedAudioPreviewDirectory + appliedMediaTemplates[mediaMode].subtitleFile : undefined}
                  language={mediaLanguage} onLanguage={setMediaLanguage}
                  dubbing={{ useSubtitle: dubbingBySubtitle, onUseSubtitle: setDubbingBySubtitle, subtitle: dubbingSubtitle, onSubtitle: setDubbingSubtitle }}
                  busy={synthesizing || Boolean(pendingMedia) || loadingTemplateSource} />}
                {needsMediaText ? <VoiceAudioComposer
                  prompt={editorPrompt}
                  onChange={setPrompt}
                  hideReferenceTools={!usesReferenceTools}
                  maxLength={maxAudioPromptLength}
                  narration={isNarrationComposer ? {
                    mode: audioInputMode,
                    layout: speechLayout,
                    onLayoutChange: setSpeechLayout,
                    onArrange: arrangeAudioPrompt,
                    arranging: arrangingAudioPrompt,
                    arrangementError: audioPromptError,
                    arrangementStatus: audioPromptStatus,
                    onReturn: () => setAudioInputMode('guided'),
                    onEditPrompt: () => {
                      if (guidedNarration && !audioGenText.trim() && narration.trim() && speechLayout !== 'dual') {
                        composeAudioPrompt();
                        return;
                      }
                      setAudioInputMode('raw');
                      requestAnimationFrame(() => document.getElementById('voice-audio-prompt')?.focus());
                    },
                    script: narration,
                    onScriptChange: setNarration,
                    onReuse: !narration && modeTexts.single?.trim() ? () => setNarration(modeTexts.single ?? '') : undefined,
                    submittedPrompt: prompt,
                  } : undefined}
                  placeholder={mediaMode === 'audio-separation' ? '例如：把人声、环境音和背景音乐各分成一条音轨。'
                    : mediaMode === 'video-voiceover' ? '例如：在人物转身时读出台词，并保留街道背景声。写明台词及开始时间。'
                    : usesPresetNarration
                      ? '例如：用 @音频1 的音色，在 [0.0s:5.0s] 说：「窗外开始下雪了。」语速自然，无配乐。'
                      : '例如：在 [0.0s:5.0s] 用温和的普通话说：「窗外开始下雪了。」保留轻微风声，无配乐。'}
                  references={audioGenLinks}
                  referenceCount={audioGenReferences.length}
                  outputCount={isNarrationComposer ? { value: audioOutputCount, onChange: setAudioOutputCount } : undefined}
                  presetVoiceNames={isNarrationComposer ? presetVoiceNames : []}
                  scene={editorScene ? {
                    title: editorScene.title,
                    voiceSource: arkVoiceSource,
                    onClear: clearSceneTemplate,
                    onChooseVoice: index => {
                      setSceneReferenceIndex(index);
                      const search = document.querySelector<HTMLInputElement>('#voice-audio-configuration input[type="search"], #voice-audio-configuration input');
                      search?.focus();
                    },
                  } : undefined}
                  maxReferences={maxReferences}
                  onUpload={() => fileInputRef.current?.click()}
                  onReference={() => setArkVoiceSource('reference')}
                  uploading={uploadingAudio || extractingAudio}
                  busy={synthesizing || arrangingAudioPrompt || Boolean(pendingMedia)}
                  supportsTimeRange={mediaMode !== 'audio-separation'}
                >
                  {synthesisActions}
                </VoiceAudioComposer> : <div className="vs-audio-composer">{synthesisActions}</div>}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav"
                  hidden
                  onChange={e => { const file = e.target.files?.[0]; if (file) void handleUploadAudio(file); }}
                />
                {usesReferenceTools && <section id="voice-reference-audio" className="vs-audio-reference-panel" aria-labelledby="voice-reference-link-title">
                  <h2 id="voice-reference-link-title">从分享链接提取参考音频</h2>
                  <div className="flex flex-wrap gap-2">
                    <input
                      className="min-w-0 flex-1 px-3 py-2 rounded-lg bg-[var(--vs-surface)] border border-[var(--vs-border)]"
                      aria-label="抖音或小红书分享链接"
                      placeholder="粘贴抖音或小红书分享链接"
                      value={audioGenLinkInput}
                      onChange={event => setAudioGenLinkInput(event.target.value)}
                      onKeyDown={event => { if (event.key === 'Enter') requestAudioGenLink(); }}
                    />
                    <Button variant="secondary" size="md" onClick={requestAudioGenLink}
                      disabled={synthesizing || uploadingAudio || extractingAudio || !referenceAudioGate.ready || !audioGenLinkInput.trim()}>
                      {extractingAudio ? '正在提取…' : '提取音频'}
                    </Button>
                  </div>
                  <ReferenceAudioRuntimeStatus gate={referenceAudioGate} />
                  {audioGenLinks.length > 0 && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {audioGenLinks.map((reference, i) => (
                        <div key={reference.assetId} className="vs-audio-reference-item">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <p className="truncate text-sm" title={reference.name}>音频 {i + 1} · {reference.name}</p>
                            <button type="button" aria-label={'移除参考音频 ' + (i + 1)}
                              disabled={synthesizing} onClick={() => removeAudioGenLink(i)}>移除</button>
                          </div>
                          <AudioPlayer audioUrl={reference.url} />
                        </div>
                      ))}
                    </div>
                  )}
                </section>}
              </div>
            )}
          </div>

          {mode !== 'audio-gen' && synthesisActions}
          </div>
          {mode !== 'audio-gen' && mode !== 'mix' && !isTts3 && (
            <section className="vs-preset-panel" aria-label="情感预设">
              <div className="flex items-center justify-between mb-2.5 gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="flex items-center gap-1.5 text-sm text-[var(--vs-text-muted)] font-medium"><Heart className="h-4 w-4" aria-hidden="true" />情感预设</span>
                  <span className="text-xs text-[var(--vs-text-muted)] opacity-70 truncate">一键应用语速、音调、音量与情感</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {SYNTHESIS_PRESETS.map(preset => {
                  const isActive = modelVersion === preset.config.modelVersion &&
                    speed === preset.config.speed &&
                    pitch === preset.config.pitch &&
                    volume === preset.config.volume &&
                    emotion === (preset.config.emotion || 'none') &&
                    subtitle === preset.config.subtitle &&
                    aigcTag === preset.config.aigcTag;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      data-workbench-control="choice"
                      aria-pressed={isActive}
                      onClick={() => {
                        setModelVersion(preset.config.modelVersion);
                        setSpeed(preset.config.speed);
                        setPitch(preset.config.pitch);
                        setVolume(preset.config.volume);
                        setEmotion(preset.config.emotion || 'none');
                        setEmotionIntensity(preset.config.emotionIntensity ?? 0.5);
                        setSubtitle(preset.config.subtitle);
                        setAigcTag(preset.config.aigcTag);
                      }}
                      className={`flex flex-col items-start gap-1 px-3 py-2.5 rounded-lg text-left transition-all ${
                        isActive
                          ? 'brand-action border'
                          : 'bg-[var(--vs-surface)]/50 border border-[var(--vs-border)]/50 hover:border-[var(--vs-primary)]/40 hover:bg-[var(--vs-surface)]'
                      }`}
                      title={preset.desc}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-base leading-none">{preset.icon}</span>
                        <span className={`text-[13px] font-semibold leading-none ${isActive ? 'text-[var(--brand-action-fg)]' : 'text-[var(--vs-text)]'}`}>
                          {preset.name}
                        </span>
                      </div>
                      <span className={`text-[11px] leading-tight line-clamp-1 ${isActive ? "text-[var(--brand-action-fg)]" : "text-[var(--vs-text-muted)]"}`}>{preset.desc}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          <section id="voice-advanced-settings" data-voice-advanced-panel aria-labelledby="voice-advanced-title" className="vs-advanced-panel">
            <header className="vs-advanced-heading">
              <Settings2 size={17} aria-hidden="true" />
              <h2 id="voice-advanced-title">高级设置</h2>
              <span>{mode === 'mix' ? 'TTS 1.0（混音）' : mode === 'audio-gen' ? 'Seed Audio 1.5' : isTts3 ? 'Doubao-TTS 3.0' : usesIclModel ? '已有授权音色（ICL 2.0）' : MODEL_VERSION_LABELS[modelVersion]} · {effectiveSampleRate / 1000}kHz {resolvedAudioFormat.toUpperCase()}</span>
            </header>
            <div id="voice-advanced-content" className="vs-advanced-fields">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <div className="text-sm text-[var(--vs-text-muted)] mb-1.5">模型版本</div>
                  <select
                    aria-label="模型版本"
                    className="w-full px-3 py-2 rounded-lg bg-[var(--vs-surface)]/80 border border-[var(--vs-border)] text-[var(--vs-text)] text-[15px] focus:outline-none focus:border-[var(--vs-primary)]/50"
                    value={mode === 'mix' ? 'seed-tts-1.0' : mode === 'audio-gen' ? ARK_SEED_AUDIO_MODEL : isTts3 ? TTS3_MODEL : usesIclModel ? 'seed-icl-2.0' : modelVersion}
                    disabled={synthesizing || mode === 'mix' || mode === 'audio-gen' || isTts3 || usesIclModel}
                    onChange={e => setModelVersion(e.target.value as typeof modelVersion)}
                  >
                    {mode === 'mix' ? <option value="seed-tts-1.0">TTS 1.0（混音）</option> : mode === 'audio-gen' ? <option value={ARK_SEED_AUDIO_MODEL}>Seed Audio 1.5</option> : isTts3 ? <option value={TTS3_MODEL}>Doubao-TTS 3.0</option> : usesIclModel ? <option value="seed-icl-2.0">已有授权音色（ICL 2.0）</option> : MODEL_VERSIONS.map(v => (
                      <option key={v.value} value={v.value}>{MODEL_VERSION_LABELS[v.value]}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="text-sm text-[var(--vs-text-muted)] mb-1.5">音频格式</div>
                  <select
                    aria-label="音频格式"
                    className="w-full px-3 py-2 rounded-lg bg-[var(--vs-surface)]/80 border border-[var(--vs-border)] text-[var(--vs-text)] text-[15px] focus:outline-none focus:border-[var(--vs-primary)]/50"
                    value={resolvedAudioFormat}
                    onChange={e => { const next = e.target.value as typeof audioFormat; setAudioFormat(next); if (next === 'ogg_opus' && ![8000,16000,24000,48000].includes(sampleRate)) setSampleRate(24000); }}
                  >
                    {FILE_AUDIO_FORMATS.filter(f => !isTts3 || f.value !== 'wav').map(f => (
                      <option key={f.value} value={f.value}>{f.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="text-sm text-[var(--vs-text-muted)] mb-1.5">采样率</div>
                  <select
                    aria-label="采样率"
                    className="w-full px-3 py-2 rounded-lg bg-[var(--vs-surface)]/80 border border-[var(--vs-border)] text-[var(--vs-text)] text-[15px] focus:outline-none focus:border-[var(--vs-primary)]/50"
                    value={effectiveSampleRate}
                    onChange={e => setSampleRate(Number(e.target.value) as typeof sampleRate)}
                  >
                    {(mode === 'audio-gen'
                      ? audioGenerationRates
                      : isTts3 ? (resolvedAudioFormat === 'ogg_opus' ? [48000] : TTS3_SAMPLE_RATES) : SAMPLE_RATES.filter(rate => audioFormat !== 'ogg_opus' || [8000, 16000, 24000, 48000].includes(rate))
                    ).map(r => (
                      <option key={r} value={r}>{r}Hz</option>
                    ))}
                  </select>
                </div>
              </div>

              {isTts3 && <div className="grid gap-2">
                <label className="grid gap-1 text-sm">
                  表达指令
                  <input value={voiceInstruction} maxLength={250} onChange={event => setVoiceInstruction(event.target.value)}
                    placeholder="例如：温柔自然，句尾稍作停顿"
                    className="rounded-lg border border-[var(--vs-border)] bg-[var(--vs-surface)] px-3 py-2" />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={subtitle} onChange={event => setSubtitle(event.target.checked)} /> 字词时间戳
                </label>
              </div>}
              {mode !== 'audio-gen' && mode !== 'mix' && !isTts3 && <div className="grid grid-cols-2 gap-4">
                <Slider label="情绪强度" value={emotionIntensity * 100 - 50} onChange={v => setEmotionIntensity((v + 50) / 100)} min={-50} max={50} />
                <Slider label="句尾静音" value={silenceFinal / 20 - 10} onChange={v => setSilenceFinal((v + 10) * 20)} min={-10} max={40} />
              </div>}


              {mode !== 'audio-gen' && mode !== 'mix' && !isTts3 && <div className="flex flex-wrap items-center gap-x-4 gap-y-3 text-xs text-[var(--vs-text-secondary)]">
                <div className="flex shrink-0 items-center gap-2">
                <span className="shrink-0">语种</span>
                <div className="w-44">
                  <select
                    aria-label="语种"
                    className="w-full px-2 py-1.5 rounded-lg bg-[var(--vs-surface)] border border-[var(--vs-border)] text-[var(--vs-text)] text-xs"
                    value={language}
                    onChange={e => setLanguage(e.target.value)}
                  >
                    <option value="auto">自动</option>
                    {EXPLICIT_LANGUAGES.map(l => (
                      <option key={l.value} value={l.value}>{l.label}</option>
                    ))}
                  </select>
                </div>
                </div>
                <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap cursor-pointer">
                  <input type="checkbox" checked={subtitle} onChange={e => setSubtitle(e.target.checked)} className="w-3.5 h-3.5" />
                  字幕
                </label>
                <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap cursor-pointer">
                  <input type="checkbox" checked={subtitleTimestamp} onChange={e => setSubtitleTimestamp(e.target.checked)} className="w-3.5 h-3.5" />
                  时间戳
                </label>
                <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap cursor-pointer">
                  <input type="checkbox" checked={useCache} onChange={e => setUseCache(e.target.checked)} className="w-3.5 h-3.5" />
                  缓存
                </label>
                <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap cursor-pointer">
                  <input type="checkbox" checked={silenceSeg} onChange={e => setSilenceSeg(e.target.checked)} className="w-3.5 h-3.5" />
                  自动切分
                </label>
                <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap cursor-pointer">
                  <input type="checkbox" checked={langDetect} onChange={e => setLangDetect(e.target.checked)} className="w-3.5 h-3.5" />
                  自动识别语种
                </label>
                <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap cursor-pointer">
                  <input type="checkbox" checked={filterMd} onChange={e => setFilterMd(e.target.checked)} className="w-3.5 h-3.5" />
                  无Markdown过滤
                </label>
                <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap cursor-pointer">
                  <input type="checkbox" checked={filterEmoji} onChange={e => setFilterEmoji(e.target.checked)} className="w-3.5 h-3.5" />
                  无Emoji过滤
                </label>
                <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap cursor-pointer">
                  <input type="checkbox" checked={latex} onChange={e => setLatex(e.target.checked)} className="w-3.5 h-3.5" />
                  LaTeX公式
                </label>
                <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap cursor-pointer">
                  <input type="checkbox" checked={aigcTag} onChange={e => setAigcTag(e.target.checked)} className="w-3.5 h-3.5" />
                  AIGC水印
                </label>
                <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap cursor-not-allowed text-[var(--vs-text-muted)]" title="当前公开的 TTS 2.0 模型不支持 SSML">
                  <input type="checkbox" checked={false} disabled className="w-3.5 h-3.5" />
                  <span>SSML <span className="text-xs">当前模型未开放</span></span>
                </label>
              </div>}
            </div>
          </section>
          </div>


            {result && (
              <div id="voice-synthesis-result" data-voice-output-card="ready" className="vs-output-card vs-output-panel scroll-mt-16 bg-[var(--vs-card)] border border-[var(--vs-border)] rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Headphones className="h-5 w-5" />
                  <span className="font-medium text-[var(--vs-text)]">合成结果</span>
                  {result.duration > 0 && (
                    <span className="text-xs text-[var(--vs-text-secondary)] ml-auto">
                      时长 {result.duration.toFixed(1)}s
                    </span>
                  )}
                </div>
                {mode === 'audio-gen' && !mediaTask && audioBatch && audioBatch.outputs.includes(result) && audioBatch.outputs.length > 1 &&
                  <label className="text-sm">试听批次结果
                    <select aria-label="试听批次结果" className="rounded-md border border-[var(--vs-border)] bg-[var(--vs-card)] px-2 py-1 ml-2"
                      value={audioBatch.outputs.indexOf(result)} onChange={event => setResult(audioBatch.outputs[Number(event.target.value)])}>
                      {audioBatch.outputs.map((_, index) => <option key={index} value={index}>第 {index + 1} 份</option>)}
                    </select>
                  </label>}
                {result.warnings?.map(warning => <p key={warning} role="status" className="text-sm text-amber-400">{warning}</p>)}
                {result.artifacts?.length ? <VoiceMediaResults artifacts={result.artifacts} token={identity.token} /> : <AudioPlayer audioUrl={result.audioUrl} />}
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--vs-text-secondary)]">
                  {result.generationId && (
                    <span className="max-w-full truncate" title={result.generationId}>任务 ID：{result.generationId}</span>
                  )}
                  {result.asset?.id && (
                    <span className="max-w-full truncate" title={result.asset.id}>资产 ID：{result.asset.id}</span>
                  )}
                  <span>实扣 {Number(result.cost || 0)} 积分</span>
                  {Number(result.quotedCredits) > Number(result.cost || 0) && (
                    <span>预留 {Number(result.quotedCredits)} 积分</span>
                  )}

                  {result.asset?.size ? <span>资产 {(result.asset.size / 1024).toFixed(1)} KB</span> : null}
                  <AudioDownloadButton
                    audioUrl={result.audioUrl} assetId={result.asset?.id} token={auth.token}
                    filename={`voice-${result.generationId || 'audio'}.${result.asset?.contentType?.includes('wav') ? 'wav' : result.asset?.contentType?.includes('ogg') ? 'ogg' : 'mp3'}`}
                    className="rounded-lg border border-[var(--vs-border)] px-3 py-1.5 font-medium text-[var(--vs-text)] hover:bg-[var(--vs-surface)]"
                  >
                    下载音频
                  </AudioDownloadButton>
                  <IntentRouteLink
                    href="/assets?category=audio"
                    className="rounded-lg border border-[var(--vs-border)] px-3 py-1.5 font-medium text-[var(--vs-text)] hover:bg-[var(--vs-surface)]"
                  >
                    打开个人资产
                  </IntentRouteLink>
                </div>

                {/* 字幕列表（开启字幕时显示） */}
                {result.subtitles && result.subtitles.length > 0 && (
                  <div className="bg-[var(--vs-surface)]/40 rounded-xl p-4 max-h-[200px] overflow-y-auto">
                    <div className="text-xs text-[var(--vs-text-secondary)] mb-2 flex items-center gap-2">
                      <span>📝</span>
                      <span>字幕（{result.subtitles.length} 句）</span>
                    </div>
                    <div className="space-y-1.5">
                      {result.subtitles.map((s, i) => (
                        <div key={i} className="flex items-baseline gap-3 text-sm">
                          <span className="text-xs text-[var(--vs-text-secondary)] font-mono w-24 shrink-0">
                            {s.startMs != null ? `${(s.startMs / 1000).toFixed(1)}s` : ''}
                          </span>
                          <span className="text-[var(--vs-text)]">{s.text}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AIGC 水印提示 */}
                {mode !== 'audio-gen' && aigcTag && (
                  <div className="text-xs text-[var(--vs-text-secondary)] bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
                    🎨 已启用 AIGC 数字水印（音频中含 AI 生成标识）
                  </div>
                )}
              </div>
            )}
        </div>
        {mode === 'audio-gen' && <VoiceAudioShowcase
          applied={templateMode === 'describe' ? appliedScene?.id ?? null : appliedMediaTemplates[templateMode]?.id ?? null}
          mode={templateMode}
          onModeChange={setTemplateMode}
          busy={synthesizing || arrangingAudioPrompt || Boolean(pendingMedia) || loadingTemplateSource}
          voicePreviewActive={Boolean(previewingSpeaker || previewLoading)}
          onStartPreview={stopVoicePreview}
          onUse={applySceneTemplate}
          onUseMedia={applyMediaTemplate}
        />}
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--vs-bg)]" />}>
      <WorkspaceContent />
    </Suspense>
  );
}

