'use client';

import { useEffect, useRef, useState } from 'react';
import { AudioLines, Compass, LoaderCircle, Pause, Play, Radio, WandSparkles } from 'lucide-react';
import { ARK_AUDIO_TASKS, VOICE_DUBBING_LANGUAGES, type ArkAudioTask } from '@/lib/vs/advanced-voice-config';
import mediaTemplateData from '@/lib/vs/seed-audio-media-templates.json';
import videoFormats from '@/lib/vs/seed-audio-video-formats.json';
import referenceSceneData from '@/lib/vs/seed-audio-reference-scenes.json';
import templates from '@/lib/vs/seed-audio-scene-templates.json';
import type { VoiceMediaMode } from './VoiceMediaWorkspace';

type SceneCover = { atlas: string; index: number };
export type VoiceAudioScene = (typeof templates)[number] & {
  cover?: SceneCover;
  previewFile?: string;
  previewDurationSeconds?: number;
  referenceAudio?: boolean;
};
export type VoiceMediaTemplate = {
  id: string;
  mode: ArkAudioTask;
  title: string;
  kind: string;
  description: string;
  prompt?: string;
  language?: string;
  subtitle?: boolean;
  subtitleFile?: string;
  sourceFile?: string;
  sourceCaption?: string;
  libraryGroup?: 'source';
  silentPreview?: boolean;
  referenceFiles?: Array<{ file: string; name: string }>;
  cover?: SceneCover;
  previews?: Array<{ label: string; file: string }>;
  videoPreview?: { file: string; poster: string; caption?: string; captionLanguage?: string };
  translatedPreviews?: Array<{ language: string; file: string; caption?: string; subtitleFile?: string }>;
};
const mediaTemplates = mediaTemplateData as VoiceMediaTemplate[];
const referenceScenes: VoiceAudioScene[] = referenceSceneData;
const workspaceScenes: VoiceAudioScene[] = templates.map(scene => ({ ...scene, previewFile: scene.id + '.mp3' }));
export const seedAudioPreviewDirectory = '/product-assets/voice-studio/template-previews/';
const taskModes = ['describe', ...Object.keys(ARK_AUDIO_TASKS)] as VoiceMediaMode[];
const languageLabels = new Map<string, string>(VOICE_DUBBING_LANGUAGES);

type Props = {
  applied: string | null;
  busy: boolean;
  voicePreviewActive: boolean;
  mode: VoiceMediaMode;
  onModeChange: (mode: VoiceMediaMode) => void;
  onStartPreview: () => void;
  onUse: (scene: VoiceAudioScene) => void;
  onUseMedia: (template: VoiceMediaTemplate) => void;
};

const artwork = {
  'lost-and-found': Compass,
  'after-work-mics': Radio,
  'last-tram': AudioLines,
} as const;

function Cover({ cover }: { cover: SceneCover }) {
  return <span className="vs-audio-scene-cover" aria-hidden="true" data-atlas={cover.atlas}
    data-column={cover.index % 3} data-row={Math.floor(cover.index / 3)}>
    {/* Each atlas is shared by its cards and clipped to the selected cell. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="vs-audio-scene-cover-image" src={'/product-assets/voice-studio/template-covers/' + cover.atlas + '.webp'}
      decoding="async" alt="" draggable={false} />
  </span>;
}

function formatPreviewDuration(seconds: number) {
  const rounded = Math.round(seconds);
  return Math.floor(rounded / 60) + ':' + String(rounded % 60).padStart(2, '0');
}

export default function VoiceAudioShowcase({ applied, busy, voicePreviewActive, mode, onModeChange, onStartPreview, onUse, onUseMedia }: Props) {
  const player = useRef<HTMLAudioElement>(null);
  const videoPlayer = useRef<HTMLVideoElement | null>(null);
  const requested = useRef<string | null>(null);
  const sequence = useRef(0);
  const [active, setActive] = useState<{ id: string; file: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playingVideo, setPlayingVideo] = useState<string | null>(null);
  const [loadingVideo, setLoadingVideo] = useState<string | null>(null);
  const [videoVariants, setVideoVariants] = useState<Record<string, string>>({});
  const resumeVideo = useRef<{ id: string; file: string; seconds: number; playing: boolean } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (voicePreviewActive) {
      player.current?.pause();
      videoPlayer.current?.pause();
    }
  }, [voicePreviewActive]);
  useEffect(() => {
    const audio = player.current;
    return () => { audio?.pause(); };
  }, []);
  useEffect(() => {
    sequence.current += 1;
    requested.current = null;
    player.current?.pause();
    videoPlayer.current?.pause();
    videoPlayer.current = null;
    resumeVideo.current = null;
    setActive(null);
    setPlaying(false);
    setPlayingVideo(null);
    setLoadingVideo(null);
    setFailed(null);
  }, [mode]);

  function pausePreview() {
    sequence.current += 1;
    requested.current = null;
    player.current?.pause();
    setActive(null);
    setPlaying(false);
  }

  async function preview(id: string, file: string) {
    const audio = player.current;
    if (!audio) return;
    const ticket = ++sequence.current;
    if (requested.current === file) {
      // Calling pause also cancels a pending play while the clip is loading.
      pausePreview();
      return;
    }

    onStartPreview();
    videoPlayer.current?.pause();
    requested.current = file;
    setActive({ id, file });
    setPlaying(false);
    setFailed(null);
    const source = seedAudioPreviewDirectory + file;
    if (audio.getAttribute('src') !== source || audio.error) audio.src = source;
    try {
      await audio.play();
    } catch {
      if (ticket !== sequence.current || requested.current !== file) return;
      requested.current = null;
      setFailed(id);
      setActive(null);
    }
  }

  function renderScene(scene: VoiceAudioScene | VoiceMediaTemplate, catalog = false) {
    const media = 'mode' in scene;
    const split = media && scene.mode === 'audio-separation';
    const video = media ? scene.videoPreview : undefined;
    const translations = media && scene.translatedPreviews || [];
    const chosenVariant = media ? videoVariants[scene.id] || (scene.mode === 'video-translation' ? 'original' : scene.language) || '' : '';
    const translation = translations.find(variant => variant.language === chosenVariant);
    const original = chosenVariant === 'original';
    const videoFile = video && (original && media ? scene.sourceFile : translation?.file ?? video.file);
    const fallbackVideoFile = videoFile && (videoFormats as Record<string, string>)[videoFile];
    const videoCaption = video && (original && media ? scene.sourceCaption : translation?.caption ?? video.caption);
    const captionLanguage = original ? 'zh' : translation?.language || video?.captionLanguage || 'en';
    const variants = media && scene.mode === 'video-translation' && video && scene.sourceFile && scene.language
      ? ['original', ...(scene.translatedPreviews ? translations.map(variant => variant.language) : [scene.language])]
      : [];
    const previews = media ? scene.previews ?? [] : scene.previewFile ? [{ label: '场景', file: scene.previewFile }] : [];
    const selected = applied === scene.id;
    const spinning = active?.id === scene.id && playing;
    const Illustration = artwork[scene.id as keyof typeof artwork] ?? AudioLines;
    return (
      <article key={scene.id} className="vs-audio-scene-card" data-scene={scene.id} data-video={Boolean(video)}
        data-selected={selected} data-playing={spinning || playingVideo === scene.id}>
        {video && videoFile ? <>
          <div className="vs-scene-video-stage">
            <video key={videoFile} controls playsInline preload={videoVariants[scene.id] ? 'metadata' : 'none'} poster={seedAudioPreviewDirectory + video.poster}
              aria-label={scene.title + '视频示例'}
              onLoadedMetadata={event => {
                const current = event.currentTarget;
                const resume = resumeVideo.current;
                // Some browsers accept an MP4 container but can decode only its
                // audio track. A successful play promise is not proof of video.
                if (!current.videoWidth && fallbackVideoFile && !current.currentSrc.endsWith('.webm')) {
                  const sameResume = resume?.id === scene.id && resume.file === videoFile;
                  resumeVideo.current = {
                    id: scene.id, file: videoFile,
                    seconds: sameResume ? resume.seconds : current.currentTime,
                    playing: sameResume ? resume.playing : !current.paused,
                  };
                  current.src = seedAudioPreviewDirectory + fallbackVideoFile;
                  current.load();
                  return;
                }
                if (resume?.id !== scene.id || resume.file !== videoFile) return;
                resumeVideo.current = null;
                current.currentTime = Math.min(resume.seconds, Math.max(0, current.duration - .05));
                if (resume.playing) void current.play().catch((error: unknown) => {
                  if (error instanceof DOMException && error.name === 'AbortError') return;
                  setLoadingVideo(null); setFailed(scene.id);
                });
              }}
              onPlay={event => {
                const current = event.currentTarget;
                if (videoPlayer.current !== current) videoPlayer.current?.pause();
                videoPlayer.current = current;
                pausePreview();
                setFailed(null);
                setPlayingVideo(scene.id);
                onStartPreview();
              }}
              onWaiting={() => setLoadingVideo(scene.id)}
              onPlaying={() => { setLoadingVideo(null); setFailed(null); setPlayingVideo(scene.id); }}
              onPause={event => { if (videoPlayer.current === event.currentTarget) { setPlayingVideo(null); setLoadingVideo(null); } }}
              onEnded={event => { if (videoPlayer.current === event.currentTarget) { setPlayingVideo(null); setLoadingVideo(null); } }}
              onError={event => {
                // A rejected source can fall through to the next format. Only
                // a video-level error or the final source means playback failed.
                if (event.target !== event.currentTarget) return;
                setFailed(scene.id);
                setLoadingVideo(null);
                if (videoPlayer.current === event.currentTarget) setPlayingVideo(null);
              }}>
              <source src={seedAudioPreviewDirectory + videoFile} type="video/mp4"
                onError={event => {
                  if (fallbackVideoFile) return;
                  (event.currentTarget.parentElement as HTMLVideoElement).pause();
                  setLoadingVideo(null); setFailed(scene.id);
                  setPlayingVideo(current => current === scene.id ? null : current);
                }} />
              {fallbackVideoFile && <source src={seedAudioPreviewDirectory + fallbackVideoFile} type="video/webm"
                onError={event => {
                  (event.currentTarget.parentElement as HTMLVideoElement).pause();
                  setLoadingVideo(null); setFailed(scene.id);
                  setPlayingVideo(current => current === scene.id ? null : current);
                }} />}
              {videoCaption && <track kind="captions" label="字幕" srcLang={captionLanguage}
                src={seedAudioPreviewDirectory + videoCaption} default />}
            </video>
            {playingVideo !== scene.id && <button type="button" className="vs-scene-video-play" aria-label={'播放视频 ' + scene.title}
              onClick={event => {
                const current = event.currentTarget.closest('.vs-scene-video-stage')?.querySelector('video');
                if (!current) return;
                setFailed(null);
                setLoadingVideo(scene.id);
                if (current.error || failed === scene.id) current.load();
                void current.play().catch((error: unknown) => {
                  if (error instanceof DOMException && error.name === 'AbortError') return;
                  setLoadingVideo(null); setFailed(scene.id);
                });
              }}><span className="vs-scene-video-play-icon"><Play size={24} fill="currentColor" aria-hidden="true" /></span></button>}
            {loadingVideo === scene.id && <span className="vs-scene-video-status" role="status"><LoaderCircle size={16} aria-hidden="true" />正在加载视频</span>}
            {media && scene.silentPreview && <span className="vs-scene-video-status">无声原片 · 做同款可配音</span>}
            {failed === scene.id && <span className="vs-scene-video-status" role="alert">播放失败，点击画面重试</span>}
          </div>
          {variants.length > 0 && <div className="vs-scene-language-options" role="group" aria-label={scene.title + '试听语言'}>
            {variants.map(language => <button type="button" key={language} aria-pressed={chosenVariant === language}
              onClick={event => {
                if (chosenVariant === language || !media) return;
                const previous = event.currentTarget.closest('article')?.querySelector('video');
                const nextFile = language === 'original' ? scene.sourceFile
                  : translations.find(variant => variant.language === language)?.file ?? video.file;
                if (previous && nextFile) {
                  resumeVideo.current = { id: scene.id, file: nextFile, seconds: previous.currentTime, playing: !previous.paused };
                  previous.pause();
                }
                setFailed(null);
                setLoadingVideo(null);
                setVideoVariants(current => ({ ...current, [scene.id]: language }));
              }}>{language === 'original' ? '原声' : languageLabels.get(language) ?? language}</button>)}
          </div>}
        </> : <div className="vs-audio-scene-art">
          <div className="vs-audio-scene-disc" aria-hidden="true">
            {scene.cover ? <Cover cover={scene.cover} /> : <Illustration size={48} strokeWidth={1.25} />}
          </div>
          {previews.length > 0 && <div className="vs-audio-scene-previews" data-single="true">
            {previews.slice(0, 1).map(clip => {
              const current = active?.file === clip.file;
              const isPlaying = current && playing;
              const label = isPlaying ? '暂停试听' : current ? '取消加载' : catalog ? '试听场景' : '试听' + clip.label;
              const name = label + ' ' + scene.title + (media && current ? ' ' + clip.label : '');
              const PlaybackIcon = isPlaying ? Pause : current ? LoaderCircle : Play;
              return <button type="button" key={clip.file} className="vs-audio-scene-play" aria-label={name}
                onClick={() => void preview(scene.id, clip.file)}>
                <PlaybackIcon size={17} aria-hidden="true" /><span>{label}</span>
              </button>;
            })}
          </div>}
          {spinning && <span className="vs-audio-scene-playing">{split ? previews.find(clip => clip.file === active?.file)?.label : '正在试听'}</span>}
          {catalog && !media && scene.previewDurationSeconds !== undefined && (
            <span className="vs-audio-scene-duration">试听 {formatPreviewDuration(scene.previewDurationSeconds)}</span>
          )}
        </div>}
        <div className="vs-audio-scene-info">
          <h3>{scene.title}</h3>
          <p>{scene.description}</p>
          {!catalog && !media && scene.prompt && <p className="vs-audio-scene-excerpt">{scene.prompt.split('\n', 1)[0]}</p>}
          {split && previews.length > 1 && <details className="vs-scene-stems">
            <summary>试听分轨</summary>
            <div className="vs-scene-stem-options">
              {previews.slice(1).map(clip => {
                const current = active?.file === clip.file;
                const Icon = current && playing ? Pause : current ? LoaderCircle : Play;
                return <button type="button" key={clip.file} aria-pressed={current && playing}
                  onClick={() => void preview(scene.id, clip.file)}><Icon size={12} aria-hidden="true" />{clip.label}</button>;
              })}
            </div>
          </details>}
          {!video && failed === scene.id && <p role="alert">场景试听暂时无法播放，请重试。</p>}
          <div className="vs-audio-scene-footer">
            <span className="vs-audio-scene-kind">{catalog && !media
              ? scene.referenceAudio ? '参考音频'
                : scene.speakerIds.length ? '预置音色 · ' + scene.speakerIds.length + ' 路' : '按描述配音'
              : scene.kind}</span>
            <button type="button" className="vs-audio-scene-use" aria-label={'做同款 ' + scene.title}
              disabled={busy} onClick={() => media
                ? onUseMedia(translation ? { ...scene, language: translation.language, subtitleFile: translation.subtitleFile } : scene)
                : onUse(scene)}>
              <WandSparkles size={15} aria-hidden="true" />{selected ? '已套用' : '做同款'}
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <section id="voice-audio-showcase" className="vs-audio-showcase" aria-labelledby="voice-audio-showcase-title">
      <header className="vs-audio-showcase-head">
        <div>
          <h2 id="voice-audio-showcase-title">声音场景模板</h2>
          <p>{mode === 'describe' ? '先试听效果，再点「做同款」载入台词和预设音色。可修改每个角色的台词，确认费用后点生成。' : '选择做同款后，核对源素材与任务要求，再确认生成。'}</p>
        </div>
      </header>
      <div className="vs-audio-template-types" role="group" aria-label="场景模板类型">
        {taskModes.map(task => (
          <button key={task} type="button" aria-pressed={task === mode}
            onClick={() => { if (task !== mode) onModeChange(task); }}>
            {task === 'describe' ? '音频生成' : ARK_AUDIO_TASKS[task].label}
          </button>
        ))}
      </div>
      {/* The labeled buttons below control this single shared player. */}
      <audio ref={player} preload="none" aria-hidden="true"
        onPlaying={() => { if (requested.current) setPlaying(true); }}
        onWaiting={() => setPlaying(false)}
        onPause={() => {
          setPlaying(false);
          if (voicePreviewActive) { requested.current = null; setActive(null); }
        }}
        onEnded={() => { requested.current = null; setActive(null); setPlaying(false); }} />
      {mode === 'describe' ? <>
        <div className="vs-audio-scene-grid" data-catalog="true" role="group" aria-label="音频生成场景目录">
          {referenceScenes.map(scene => renderScene(scene, true))}
        </div>
        <h3 className="vs-audio-workspace-samples-title">工作台试听示例</h3>
        <div className="vs-audio-scene-grid">{workspaceScenes.map(scene => renderScene(scene))}</div>
      </> : <div className="vs-audio-scene-grid" data-media-layout={mode === 'audio-separation' ? 'tracks' : 'video'}>
        {mediaTemplates.filter(template => template.mode === mode && !template.libraryGroup).map(scene => renderScene(scene))}
      </div>}
      {mediaTemplates.some(template => template.mode === mode && template.libraryGroup === 'source') && <details className="vs-audio-workspace-samples">
        <summary className="vs-audio-workspace-samples-title">本站视频素材</summary>
        <div className="vs-audio-scene-grid" data-media-layout="video">
          {mediaTemplates.filter(template => template.mode === mode && template.libraryGroup === 'source').map(scene => renderScene(scene))}
        </div>
      </details>}
    </section>
  );
}
