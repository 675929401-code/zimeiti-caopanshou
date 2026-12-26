'use client';

import { useEffect, useRef, useState } from 'react';
import videoFormats from '@/lib/vs/seed-audio-video-formats.json';
import { Upload } from 'lucide-react';
import { ARK_AUDIO_TASKS, VOICE_DUBBING_LANGUAGES, type ArkAudioTask } from '@/lib/vs/advanced-voice-config';
import { VOICE_DUBBING_SUBTITLE_LIMIT } from '@/lib/vs/voice-dubbing-subtitles';
import AudioPlayer from './AudioPlayer';
import AudioDownloadButton from './AudioDownloadButton';
import type { VoiceArtifact } from '@/lib/vs/voice-artifacts';

export type VoiceMediaSource = { assetId: string; name: string; duration: number; templateFile?: string; previewFile?: File };
export type VoiceDubbingSubtitle = VoiceMediaSource & { cueCount: number };
export type VoiceMediaMode = 'describe' | ArkAudioTask;

export async function uploadVoiceMedia(
  task: ArkAudioTask, token: string, input: File | string, kind: 'media' | 'subtitle',
): Promise<VoiceMediaSource & { cueCount: number }> {
  let body: FormData | string;
  let name: string;
  const headers: Record<string, string> = { Authorization: 'Bearer ' + token };
  if (typeof input === 'string') {
    // The original already lives on the server. Avoid downloading and then
    // re-uploading a large video just to apply its template.
    body = JSON.stringify({ templateFile: input });
    name = input.split('/').at(-1)!;
    headers['Content-Type'] = 'application/json';
  } else {
    if (kind === 'subtitle' && input.size > VOICE_DUBBING_SUBTITLE_LIMIT) throw new Error('请上传 128 KB 以内的 SRT 字幕。');
    body = new FormData();
    body.set('file', input);
    name = input.name;
  }
  const query = new URLSearchParams({ task });
  if (kind === 'subtitle') query.set('kind', 'subtitle');
  const response = await fetch('/api/voice/media-reference?' + query,
    { method: 'POST', headers, body, signal: AbortSignal.timeout(60_000) });
  const reply = await response.json();
  if (!response.ok || !reply.success || !reply.data?.assetId) throw new Error(reply.message || '素材上传暂未完成。');
  return {
    assetId: reply.data.assetId, name, duration: reply.data.duration, cueCount: reply.data.cueCount ?? 0,
    templateFile: typeof input === 'string' ? input : undefined,
    previewFile: kind === 'media' && typeof input !== 'string' ? input : undefined,
  };
}

export function VoiceMediaTaskSwitcher({ mode, setMode, busy }: {
  mode: VoiceMediaMode; setMode: (mode: VoiceMediaMode) => void; busy: boolean;
}) {
  return (
    <div className="vs-audio-media-modes" role="group" aria-label="音频生成任务">
      <button type="button" disabled={busy} aria-pressed={mode === 'describe'} onClick={() => setMode('describe')}>文生音频</button>
      {(Object.keys(ARK_AUDIO_TASKS) as ArkAudioTask[]).map(task => (
        <button type="button" key={task} disabled={busy} aria-pressed={mode === task} onClick={() => setMode(task)}>
          {ARK_AUDIO_TASKS[task].label}
        </button>
      ))}
    </div>
  );
}

function SourcePreview({source, audio, caption}: {source: VoiceMediaSource; audio:boolean; caption?:string}) {
  const video = useRef<HTMLVideoElement>(null);
  const sound = useRef<HTMLAudioElement>(null);
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    const player = video.current ?? sound.current;
    if(!player || !source.previewFile) return;
    const url = URL.createObjectURL(source.previewFile);
    player.src = url;
    return ()=>{player.pause();player.removeAttribute('src');URL.revokeObjectURL(url);};
  },[source.previewFile]);
  const original = source.templateFile;
  const fallback = original && (videoFormats as Record<string,string>)[source.name];
  const compatible = fallback && original.slice(0,original.lastIndexOf('/')+1)+fallback;
  return <div className="vs-source-preview">
    {audio ? <audio ref={sound} controls preload="metadata" aria-label="分轨前原声" src={original} onError={()=>setFailed(true)}/> :
      <video ref={video} controls playsInline preload="metadata" aria-label="配音前原片"
        onLoadedMetadata={event=>{
          const current = event.currentTarget;
          if (!current.videoWidth && compatible && !current.currentSrc.endsWith('.webm')) current.src = compatible;
        }}
        onError={()=>setFailed(true)}>
        {original && <source src={original}/>}
        {compatible && <source src={compatible} type="video/webm"/>}
        {caption && original && <track kind="captions" src={caption} srcLang="zh" label="原声字幕" default/>}
      </video>}
    {failed && <small role="status">浏览器无法播放原件，请检查素材格式。</small>}
  </div>;
}

export function VoiceMediaInput({ task, token, source, onSource, exampleSource, exampleSubtitle, sourceCaption, language, onLanguage, dubbing, busy, available }: {
  task: ArkAudioTask; token: string; source?: VoiceMediaSource;
  onSource: (source: VoiceMediaSource | undefined) => void;
  exampleSource?: string;
  exampleSubtitle?: string;
  sourceCaption?: string;
  language: string; onLanguage: (language: string) => void; busy: boolean;
  dubbing: {
    useSubtitle: boolean; onUseSubtitle: (useSubtitle: boolean) => void;
    subtitle?: VoiceDubbingSubtitle; onSubtitle: (subtitle: VoiceDubbingSubtitle | undefined) => void;
  };
  available: boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const subtitlePicker = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<'media' | 'subtitle' | null>(null);
  const [error, setError] = useState('');
  const isAudio = task === 'audio-separation';
  const noun = isAudio ? '音频' : '视频';
  async function upload(input: File | string, kind: 'media' | 'subtitle') {
    if (!available || busy || uploading) return;
    setError('');
    setUploading(kind);
    try {
      const uploaded = await uploadVoiceMedia(task, token, input, kind);
      if (kind === 'subtitle') dubbing.onSubtitle(uploaded);
      else onSource(uploaded);
    } catch (error) {
      setError(error instanceof Error ? error.message : '素材上传暂未完成。');
    } finally {
      setUploading(null);
      const field = kind === 'subtitle' ? subtitlePicker.current : picker.current;
      if (field) field.value = '';
    }
  }
  return (
    <div className="vs-audio-media-input" data-source-ready={!!source || undefined}>
      {source && <SourcePreview key={source.assetId} source={source} audio={isAudio} caption={source.templateFile===exampleSource ? sourceCaption : undefined}/>}
      {!available && <p role="status">当前环境未开放{ARK_AUDIO_TASKS[task].label}，可查看和编辑模板。</p>}
      <input type="file" hidden ref={picker} disabled={!available} accept={isAudio ? '.mp3,.wav' : '.mp4,.mov'}
        onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file, 'media'); }} />
      <button type="button" disabled={!available || busy || Boolean(uploading)} onClick={() => picker.current?.click()}>
        <Upload size={15} aria-hidden="true" />
        {uploading === 'media' ? '正在上传…' : (source ? '更换' : '上传') + noun}
      </button>
      {exampleSource && exampleSource !== source?.templateFile && <button type="button" disabled={!available || busy || Boolean(uploading)}
        onClick={() => void upload(exampleSource, 'media')}>{(source ? '换成' : '载入') + '示例' + noun}</button>}
      {source && <>
        <span className="vs-import-name" title={source.name}>{source.name} · {source.duration.toFixed(1)} 秒</span>
        <button type="button" disabled={busy || Boolean(uploading)} onClick={() => onSource(undefined)}>移除</button>
      </>}
      {!source && !uploading && <span>{isAudio ? 'MP3 或 WAV · 2–360 秒' : 'MP4 或 MOV · 4–360 秒 · 建议 720p，12–60 帧/秒'}</span>}
      {task === 'video-translation' && (
        <><label>
          翻配语种
          <select value={language} aria-label="翻配语种" onChange={event => onLanguage(event.target.value)} disabled={busy}>
            {VOICE_DUBBING_LANGUAGES.map(([code, label]) => <option value={code} key={code}>{label}</option>)}
          </select>
        </label>
        <label>
          翻配方式
          <select aria-label="翻配方式" value={dubbing.useSubtitle ? 'subtitle' : 'auto'}
            onChange={event => { dubbing.onUseSubtitle(event.target.value === 'subtitle'); setError(''); }} disabled={busy || Boolean(uploading)}>
            <option value="auto">自动翻译配音</option>
            <option value="subtitle">按目标字幕配音</option>
          </select>
        </label>
        {dubbing.useSubtitle && <div className="vs-dubbing-subtitle" role="group" aria-label="目标语言字幕">
          <input type="file" hidden ref={subtitlePicker} disabled={!available} accept=".srt"
            onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file, 'subtitle'); }} />
          <button type="button" disabled={!available || busy || Boolean(uploading)} onClick={() => subtitlePicker.current?.click()}>
            <Upload size={15} aria-hidden="true" />{uploading === 'subtitle' ? '正在上传字幕…' : dubbing.subtitle ? '更换 SRT 字幕' : '上传 SRT 字幕'}
          </button>
          {exampleSubtitle && exampleSubtitle !== dubbing.subtitle?.templateFile && <button type="button"
            disabled={!available || busy || Boolean(uploading)} onClick={() => void upload(exampleSubtitle, 'subtitle')}>载入示例字幕</button>}
          {dubbing.subtitle && <>
            <span title={dubbing.subtitle.name}>{dubbing.subtitle.name} · {dubbing.subtitle.cueCount} 条</span>
            <button type="button" disabled={busy || Boolean(uploading)} onClick={() => { dubbing.onSubtitle(undefined); setError(''); }}>移除字幕</button>
          </>}
          <small>UTF-8 格式。请使用与所选目标语种一致的译文，模型会按字幕原文和时间轴配音。</small>
        </div>}
        </>
      )}
      {error && <p className="vs-action-error" role="alert">{error}</p>}
    </div>
  );
}

const TRACK_NAMES: Record<string, string> = { speaker: '人声', sfx: '音效', bgm: '背景音乐', composite: '复合音轨' };

export function VoiceMediaResults({ artifacts, token }: { artifacts: VoiceArtifact[]; token: string }) {
  return (
    <div className="vs-audio-media-results" aria-label="生成产物">
      {artifacts.map((artifact, index) => {
        const label = artifact.kind === 'video' ? '配音后的视频'
          : artifact.kind === 'subtitle' ? (artifact.description || '成品字幕')
          : artifact.kind === 'source-subtitle' ? '原语字幕'
          : TRACK_NAMES[artifact.track || ''] || ('音轨 ' + (index + 1));
        const extension = artifact.kind === 'video' ? (artifact.contentType === 'video/quicktime' ? 'mov' : 'mp4')
          : artifact.kind !== 'audio' ? 'srt'
          : artifact.contentType === 'audio/wav' ? 'wav' : artifact.contentType === 'audio/ogg' ? 'ogg' : 'mp3';
        return <div key={artifact.id}>
          <strong>{label}</strong>
          {artifact.description && artifact.description !== label && <p>{artifact.description}</p>}
          {artifact.kind === 'video' && <video controls preload="metadata" src={artifact.url} aria-label={label} />}
          {artifact.kind === 'audio' && <AudioPlayer audioUrl={artifact.url} />}
          {artifact.kind === 'audio'
            ? <AudioDownloadButton audioUrl={artifact.url} assetId={artifact.id} token={token} filename={label + '.' + extension} className="vs-media-download">{'下载' + label}</AudioDownloadButton>
            : <a className="vs-media-download" href={artifact.url + '?download=1'} download={label + '.' + extension}>下载{label}</a>}
        </div>;
      })}
    </div>
  );
}
