'use client';

import { useEffect, useRef, useState } from 'react';
import { AudioLines, CircleAlert, Ellipsis, LoaderCircle, Pause, Play } from 'lucide-react';
import { IntentRouteLink } from '@/components/intent-route-link';
import type { VoiceGeneration } from '@/lib/types';
import type { VoiceArtifact } from '@/lib/vs/voice-artifacts';
import { resolvePlayableAudio } from '@/lib/vs/owned-audio';
import { voiceDecimal, voicePayment, type VoiceWallet } from '@/lib/vs/voice-wallet';
import AudioDownloadButton from './AudioDownloadButton';
import { VoiceMediaResults } from './VoiceMediaWorkspace';

export interface VoiceResult {
  createdAt: string;
  excerpt?: string;
  aigcTag?: boolean;
  voiceLabel?: string;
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
  voiceWallet?: VoiceWallet;
  paidAmount?: number;
  refundedAmount?: number;
  originalDuration?: number;
  billableCharacters?: number;
  billedSeconds?: number;
  retailPrice?: number;
  asset?: {
    id?: string;
    storageKey?: string;
    storageProvider?: string;
    contentType?: string;
    size?: number;
  } | null;
}

const ROW_LIMIT = 12;

export function fromVoiceHistory(item: VoiceGeneration): VoiceResult {
  const url = item.outputAudioUrl || '';
  return {
    audioUrl: /^(?:\/(?![\/\\])|https?:\/\/)/i.test(url) ? url : '',
    duration: item.outputDuration || 0,
    generationId: item.id, createdAt: item.createdAt, excerpt: item.inputText?.slice(0, 100),
    cost: item.cost, artifacts: item.artifacts, voiceLabel: item.voiceModelName,
    originalDuration: item.originalDuration, voiceWallet: item.voiceWallet,
    billableCharacters: item.billableCharacters, billedSeconds: item.billedSeconds,
    paidAmount: item.voicePayment, refundedAmount: item.voiceRefund,
    asset: item.outputAssetId ? {id: item.outputAssetId, contentType: item.outputContentType, size: item.outputFileSize} : null,
  };
}

function resultKey(row: VoiceResult) {
  return row.generationId || row.asset?.id || row.artifacts?.[0]?.id || row.createdAt;
}

function uniqueResults(rows: VoiceResult[]) {
  const seen = new Set<string>();
  const assets = new Set<string>();
  return rows.filter(row => {
    const id = resultKey(row);
    const asset = row.asset?.id;
    if ((!row.audioUrl && !row.artifacts?.length) || seen.has(id) || (asset && assets.has(asset))) return false;
    seen.add(id);
    if (asset) assets.add(asset);
    return true;
  }).slice(0, ROW_LIMIT);
}

// Mounted inside the workspace keyed to the signed-in user. No signed URL is persisted in the browser.
export function useVoiceResults(token: string) {
  const [latest, setLatest] = useState<VoiceResult[]>([]);
  const [history, setHistory] = useState<VoiceResult[]>([]);
  const [retry, setRetry] = useState(0);
  const [readError, setReadError] = useState(false);
  useEffect(() => {
    if (!token) return;
    const control = new AbortController();
    setReadError(false);
    void (async () => {
      try {
        const response = await fetch('/api/voice/history?scope=workspace&page=1&pageSize=20', {
          cache: 'no-store', headers: {Authorization: 'Bearer ' + token},
          signal: AbortSignal.any([control.signal, AbortSignal.timeout(15000)]),
        });
        if (!response.ok) throw new Error();
        const payload = await response.json();
        if (!payload?.success || !Array.isArray(payload.data?.items)) throw new Error();
        const rows = payload.data.items.filter((item: VoiceGeneration) => item?.id && item.status === 'success')
          .map(fromVoiceHistory);
        if (!control.signal.aborted) setHistory(uniqueResults(rows));
      } catch {
        if (!control.signal.aborted) setReadError(true);
      }
    })();
    return () => control.abort();
  }, [token, retry]);

  return {
    rows: uniqueResults([...latest, ...history]),
    remember: (result: VoiceResult) => setLatest(current => uniqueResults([result, ...current])),
    readError, reload: () => setRetry(n => n + 1),
  };
}

export type VoiceProgress = {
  startedAt: number;
  name: string;
  estimateMs: number;
  batchSize: number;
};

function estimatedPercent(start: number, estimateMs: number) {
  const elapsed = start ? Math.max(0, Date.now() - start) : 0;
  return Math.min(94, Math.max(1, Math.floor(95 * (1 - Math.exp(-elapsed / estimateMs)))));
}

function PendingRow({ task, disconnected, readyCount }: {
  task: VoiceProgress; disconnected: boolean; readyCount: number;
}) {
  const [percent, setPercent] = useState(() => estimatedPercent(task.startedAt, task.estimateMs));
  useEffect(() => {
    if (disconnected) return;
    const start = task.startedAt || Date.now();
    const update = () => setPercent(estimatedPercent(start, task.estimateMs));
    update();
    const timer = window.setInterval(update, 350);
    return () => window.clearInterval(timer);
  }, [task.startedAt, task.estimateMs, disconnected]);
  return <li className="vs-take vs-take-pending" data-voice-output-card="pending">
    <div className="vs-take-line">
      <span className="vs-take-wave" aria-hidden="true">{[1,2,3,4,5].map(i => <i key={i} />)}</span>
      <div className="vs-take-main">
        <strong>{task.name}</strong>
        <div className="vs-take-meta">
          <span role="status">{disconnected ? '正在恢复连接' : '生成中'}{task.batchSize > 1 && ' · ' + Math.min(readyCount + 1, task.batchSize) + '/' + task.batchSize}</span>
          {!disconnected && <span>预计进度 {percent}%</span>}
        </div>
      </div>
    </div>
    <div className="vs-take-track" role="progressbar" aria-label="预计合成进度"
      aria-valuenow={disconnected ? undefined : percent} aria-valuetext={disconnected ? '正在恢复连接' : '预计 ' + percent + '%'}>
      <span style={{width: percent + '%'}} />
    </div>
  </li>;
}

function durationText(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  if (seconds < 60) return seconds.toFixed(1) + ' 秒';
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

function ReadyRow({row, token, active, onToggle}: {
  row: VoiceResult; token: string; active: boolean; onToggle: (play: boolean) => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(row.duration || 0);
  const [failed, setFailed] = useState(false);
  const name = row.voiceLabel || '场景配音';
  const created = new Date(row.createdAt);
  const stamp = Number.isFinite(created.valueOf()) ? created.toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }) : '';
  const ext = row.asset?.contentType?.includes('wav') ? 'wav' : row.asset?.contentType?.includes('ogg') ? 'ogg' : 'mp3';
  const seek = useRef(0);
  const toggle = useRef(onToggle);
  useEffect(() => { toggle.current = onToggle; }, [onToggle]);
  useEffect(() => {
    const player = audio.current;
    if (!active || !player || !row.audioUrl) return;
    const controller = new AbortController();
    let release = () => {};
    setFailed(false);
    setLoading(true);
    void resolvePlayableAudio(row.audioUrl, controller.signal).then(async resolved => {
      if (controller.signal.aborted) { resolved.release(); return; }
      release = resolved.release;
      player.src = resolved.url;
      if (seek.current > 0) player.currentTime = seek.current;
      await player.play();
    }).catch(() => {
      if (!controller.signal.aborted) { setFailed(true); toggle.current(false); }
    });
    return () => {
      controller.abort();
      player.pause();
      player.removeAttribute('src');
      player.load();
      release();
      setPlaying(false);
      setLoading(false);
    };
  }, [row.audioUrl, active]);
  const usage = row.billableCharacters ? '计费 ' + row.billableCharacters + ' 字符'
    : row.billedSeconds ? '计费 ' + voiceDecimal(row.billedSeconds) + ' 秒' : '';
  const price = row.voiceWallet && row.paidAmount != null
    ? voicePayment(row.voiceWallet, row.paidAmount, row.paidAmount) : '';
  return <li className="vs-take" data-voice-output-card="ready" data-playing={playing || undefined}>
    <div className="vs-take-line">
      {row.audioUrl ? <button type="button" className="vs-take-play"
        aria-label={(loading ? '取消加载 ' : playing ? '暂停成品 ' : '播放成品 ') + name}
        onClick={() => onToggle(!active)}>
        {loading ? <LoaderCircle size={15} className="animate-spin motion-reduce:animate-none"/> : playing ?
          <Pause size={14} fill="currentColor"/> : <Play size={13} fill="currentColor"/>}
      </button> : <AudioLines size={18} aria-hidden="true"/>}
      <div className="vs-take-main">
        <strong title={row.excerpt || name}>{name}</strong>
        <div className="vs-take-meta">
          {!active && <time dateTime={row.createdAt}>{stamp}</time>}
          {!!duration && <span>{active && position > 0 ? durationText(position) + ' / ' : ''}{durationText(duration)}</span>}
        </div>
        {row.voiceWallet === 'cash' && price && <div className="vs-take-bill">
          {usage && <span>{usage}</span>}<span title="实扣金额">实扣 {price}</span>
        </div>}
      </div>
      {row.audioUrl && <AudioDownloadButton className="vs-take-download" token={token} audioUrl={row.audioUrl}
        assetId={row.asset?.id} filename={'voice-' + (row.generationId || row.asset?.id || 'audio') + '.' + ext}>下载</AudioDownloadButton>}
    </div>
    {row.audioUrl && <>
      <audio ref={audio} hidden preload="none" aria-label={'试听生成配音 ' + name}
        onPlaying={() => {setLoading(false);setPlaying(true);}}
        onLoadedMetadata={e => {if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);}}
        onTimeUpdate={e => {
          if (!e.currentTarget.hasAttribute('src') || e.currentTarget.ended) return;
          seek.current = e.currentTarget.currentTime;
          setPosition(seek.current);
        }}
        onEnded={() => {seek.current = 0;setPosition(0);onToggle(false);}}
        onError={event => {
          if (event.currentTarget.hasAttribute('src')) {setFailed(true);onToggle(false);}
        }} />
      <input type="range" className="vs-take-seek" aria-label={'播放进度 ' + name} min={0} max={duration || 1}
        value={Math.min(position, duration || 1)} step="0.01" disabled={!duration}
        aria-valuetext={durationText(position) + ' / ' + durationText(duration)}
        onChange={event => {
          const next = event.currentTarget.valueAsNumber;
          seek.current = next;
          setPosition(next);
          if (audio.current?.readyState) audio.current.currentTime = next;
        }}
        style={{'--played': (duration ? position * 100 / duration : 0) + '%'} as React.CSSProperties} />
    </>}
    {failed && <p role="alert">音频暂时无法播放，请重新点击播放。</p>}
    {row.warnings?.map(warning => <p key={warning} role="status">{warning}</p>)}
    {row.artifacts?.length ? <VoiceMediaResults artifacts={row.artifacts} token={token}/> : null}
    <details className="vs-take-info">
      <summary aria-label={'配音详情 ' + name} title="配音详情"><Ellipsis size={16}/></summary>
      <div>
        {row.excerpt && <p>{row.excerpt}</p>}
        {price && <p>实扣 {price}</p>}
        {!!row.refundedAmount && row.voiceWallet && <p>已退 {voicePayment(row.voiceWallet, row.refundedAmount, row.refundedAmount)}</p>}
        {!!row.originalDuration && row.originalDuration !== row.duration && <p>原始时长 {voiceDecimal(row.originalDuration)} 秒</p>}
        {row.aigcTag && <p>已添加 AI 生成标识</p>}
        {!!row.asset?.size && <p>文件大小 {(row.asset.size / 1024).toFixed(1)} KB</p>}
        {row.generationId && <p>任务 ID　{row.generationId}</p>}
        {row.asset?.id && <p>资产 ID　{row.asset.id}</p>}
        {row.subtitles?.map((s, i) => <p key={i}>{(s.startMs / 1000).toFixed(1)}s　{s.text}</p>)}
      </div>
    </details>
  </li>;
}

export default function VoiceResultList({list, task, disconnected, readyCount, failure, token}: {
  list: ReturnType<typeof useVoiceResults>; task: VoiceProgress | null;
  disconnected: boolean; readyCount: number; failure: string; token: string;
}) {
  const [activeId, setActiveId] = useState('');
  const scroller = useRef<HTMLUListElement>(null);
  const firstKey = list.rows[0] && resultKey(list.rows[0]);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; }, [firstKey, task?.startedAt, failure]);
  if (!task && !failure && !list.rows.length && !list.readError) return null;

  return <section id="voice-synthesis-result" aria-label="合成结果" className="vs-take-list">
    <div className="vs-take-label"><h2>合成结果</h2>
      <IntentRouteLink href="/assets?category=audio" aria-label="打开个人资产">个人资产</IntentRouteLink>
    </div>
    <ul ref={scroller} aria-label="最近的配音">
      {task && <PendingRow key={task.startedAt} task={task} disconnected={disconnected} readyCount={readyCount}/>}
      {!task && failure && <li role="alert" className="vs-take vs-take-failed">
        <CircleAlert size={16} aria-hidden="true"/><span>{failure}</span>
      </li>}
      {list.rows.map(row => {
        const id = resultKey(row);
        return <ReadyRow key={id} row={row} active={id === activeId} token={token}
          onToggle={play => setActiveId(current => play ? id : current === id ? '' : current)} />;
      })}
      {list.readError && <li className="vs-take">暂时无法读取之前的配音。<button type="button" onClick={list.reload}>重新读取</button></li>}
    </ul>
  </section>;
}
