'use client';

import { useRef, useState } from 'react';
import { AudioLines, ChevronDown, LoaderCircle, Upload } from 'lucide-react';
import { recordingLimits, usableRecording, type FinishedRecording } from '@/lib/vs/recording-reference';

interface Props {
  locked: boolean;
  available: boolean;
  uploading: boolean;
  dual: boolean;
  error: string;
  takes: FinishedRecording[];
  onUpload: (file: File | FinishedRecording) => void;
  onDescribe?: () => void;
}

export default function VoiceReferenceGuide({locked, available, uploading, dual, error, takes, onUpload, onDescribe}: Props) {
  const chooser = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  const recent = takes.filter(usableRecording);
  const disabled = locked || !available;

  function select(files: FileList | null) {
    if (disabled || !files?.length) return;
    if (files.length > 1) {
      setSelectionError('请先选择一段录音，进入参考配音后可继续添加。');
      return;
    }
    setSelectionError('');
    onUpload(files[0]);
  }

  return <div className="vs-reference-picker"
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
      setOver(!disabled);
    }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
    onDrop={event => { event.preventDefault(); setOver(false); select(event.dataTransfer.files); }}>
    <input type="file" hidden ref={chooser} accept=".mp3,.wav,audio/mpeg,audio/mp3,audio/wav,audio/x-wav"
      onChange={event => { select(event.target.files); event.target.value = ''; }} />
    <button className="vs-attach-guide" type="button" disabled={disabled} data-dragging={over || undefined}
      aria-describedby="vs-reference-terms vs-reference-rights" aria-busy={uploading} onClick={() => chooser.current?.click()}>
      {uploading ? <LoaderCircle size={18} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Upload size={18} aria-hidden />}
      <span><strong>{uploading ? '正在上传录音…' : over ? '松开添加录音' : '上传参考音频'}</strong>
        <small aria-hidden="true">{recordingLimits}</small></span>
    </button>
    <p id="vs-reference-terms">{available ? <>{dual ? '角色一参考' : '参考配音'}使用 Seed Audio 1.5，按时长计费，不占音色槽。</> : '参考配音暂不可用，仍可使用当前模型。'}</p>
    <p id="vs-reference-rights">仅使用自有或已获授权的录音。</p>
    {(selectionError || error) && <p role="alert">{selectionError || error}</p>}
    {available && <div className="vs-take-options">
      {recent.length > 0 && <details
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.currentTarget.open = false;
            event.currentTarget.querySelector('summary')?.focus();
          }
        }}>
        <summary>从成品选<ChevronDown size={13} aria-hidden /></summary>
        <div>{recent.map(take => (
          <button key={take.asset!.id} type="button" disabled={disabled}
            onClick={() => { setSelectionError(''); onUpload(take); }}>
            <AudioLines size={15} aria-hidden />
            <span>{take.voiceLabel || '我的配音'}<small>{new Date(take.createdAt).toLocaleString('zh-CN')}</small></span>
            <small>{Number(take.duration.toFixed(1))} 秒</small>
          </button>
        ))}</div>
      </details>}
      {onDescribe && <button type="button" disabled={locked} onClick={onDescribe}>按描述配音</button>}
    </div>}
  </div>;
}
