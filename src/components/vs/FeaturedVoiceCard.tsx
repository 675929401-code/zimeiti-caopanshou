'use client';
import VoicePortrait from '@/components/vs/VoicePortrait';
import { ArrowUpRight, Heart, LoaderCircle, Play, Square, X } from 'lucide-react';
import VoiceRecord from './VoiceRecord';

import React, { useState, useRef, useEffect, useCallback, useId } from 'react';
import { loadPreview, clearCachedPreview } from '@/lib/vs/preview-cache';

export interface FeaturedVoiceData {
  speakerId: string;
  name: string;
  avatar?: string;
  tags?: string[];
  description: string;
  highlight?: string;
  gender?: string;
}

interface FeaturedVoiceCardProps {
  voice: FeaturedVoiceData;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onUseInWorkspace?: () => void;
  onRemove?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  actionLabel?: string;
  previewDisabled?: boolean;
  compact?: boolean;
}

// The catalogue, curated collections and personal voices share one audio coordinator.
export default function FeaturedVoiceCard({ voice, isFavorite = false, onToggleFavorite, onUseInWorkspace, onRemove, actionLabel = '使用', previewDisabled = false, compact = false }: FeaturedVoiceCardProps) {
  const instanceId = useId().replace(/:/g, '');
  const nameId = `voice-name-${instanceId}`;
  const [transport, setTransport] = useState<'idle' | 'loading' | 'playing'>('idle');
  const previewing = transport !== 'idle';
  const [previewError, setPreviewError] = useState<string | null>(null);
  const audioRef=useRef<HTMLAudioElement|null>(null),sequence=useRef(0),active=useRef(false);
  const stopRef=useRef<()=>void>(()=>{});
  const coordinator=()=>window as typeof window & {__voicePreviewStop?:()=>void};
  const stop=useCallback(()=>{sequence.current++;active.current=false;const audio=audioRef.current;if(audio){audio.pause();audio.onended=null;audio.onerror=null;if(audio.src.startsWith('blob:'))URL.revokeObjectURL(audio.src);audio.src='';audioRef.current=null;}setTransport('idle');if(coordinator().__voicePreviewStop===stopRef.current)delete coordinator().__voicePreviewStop;},[]);
  stopRef.current=stop;
  async function handlePreview(event:React.MouseEvent){
    event.stopPropagation();if(active.current){stop();return;}
    coordinator().__voicePreviewStop?.();coordinator().__voicePreviewStop=stopRef.current;
    const ticket=++sequence.current;active.current=true;setPreviewError(null);setTransport('loading');
    try{
      const {audioUrl}=await loadPreview(voice.speakerId);
      if(ticket!==sequence.current){if(audioUrl.startsWith('blob:'))URL.revokeObjectURL(audioUrl);return;}
      const audio=new Audio(audioUrl);audioRef.current=audio;
      audio.onended=()=>{if(ticket===sequence.current)stop();};
      audio.onerror=()=>{if(ticket===sequence.current){stop();void clearCachedPreview(voice.speakerId);setPreviewError('音频加载失败，请点击重新试听');}};
      await audio.play();
      if (ticket === sequence.current) setTransport('playing');
    }catch(error){if(ticket===sequence.current){stop();setPreviewError(error instanceof DOMException&&error.name==='NotAllowedError'?'浏览器尚未允许播放，请再次点击试听':error instanceof Error?error.message:'试听失败，请点击重试');}}
  }
  useEffect(()=>()=>{sequence.current++;active.current=false;const audio=audioRef.current;if(audio){audio.pause();if(audio.src.startsWith('blob:'))URL.revokeObjectURL(audio.src);}if(coordinator().__voicePreviewStop===stopRef.current)delete coordinator().__voicePreviewStop;},[]);

  return (
    <article aria-labelledby={nameId} data-voice-id={voice.speakerId}
      data-playing={transport === 'playing'} className="vl-card">
      <button type="button" className="vl-preview" disabled={previewDisabled}
        onClick={handlePreview} aria-busy={transport === 'loading'}
        aria-label={(previewing ? '停止试听 ' : '试听 ') + voice.name}
        title={previewDisabled ? '音色授权不可用' : previewing ? '停止试听' : '点击试听'}>
        {transport === 'loading' && <LoaderCircle aria-hidden="true" className="vl-wait" size={17} />}
        <VoiceRecord speaker={voice.speakerId} playing={transport === 'playing'}
          label={<VoicePortrait speakerId={voice.speakerId} name={voice.name} gender={voice.gender} />}>
          {previewing ? <Square size={12} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
        </VoiceRecord>
      </button>
      <div className="vl-info">
        <h3 id={nameId} title={voice.name}>{voice.name}</h3>
        <p title={voice.description}>{voice.description}</p>
        {!compact && !!voice.tags?.length && <small>{voice.tags.slice(0, 2).join(' · ')}</small>}
      </div>
      <div className="vl-actions">
        {onRemove && (
          <button type="button" onClick={onRemove} className="vl-remove"
            aria-label={`移除 ${voice.name}`} title="移除音色">
            <X size={15} aria-hidden="true" />
          </button>
        )}
        {onToggleFavorite && (
          <button type="button" onClick={onToggleFavorite} className="vl-favorite"
            title={isFavorite ? '取消收藏' : '收藏'}
            aria-label={(isFavorite ? '取消收藏 ' : '收藏 ') + voice.name} aria-pressed={isFavorite}>
            <Heart size={17} strokeWidth={1.6} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        )}
        {onUseInWorkspace && (
          <button type="button" onClick={onUseInWorkspace} className="vl-use"
            title={actionLabel === '合成' ? '在合成工作台打开' : '跳转到语音合成'}>
            {actionLabel}<ArrowUpRight size={13} strokeWidth={1.7} aria-hidden="true" />
          </button>
        )}
      </div>
      {previewError && <p role="alert" className="vl-listen-error">{previewError}</p>}
    </article>
  );
}
