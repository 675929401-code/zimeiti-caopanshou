'use client';

import {useState,useEffect,useRef} from 'react';
import { AudioLines, Check, ChevronDown, Mic2, Waves } from 'lucide-react';
import { ARK_SEED_AUDIO_MODEL } from '@/lib/vs/seed-audio-config';
import { TTS3_MODEL } from '@/lib/vs/advanced-voice-config';

export type VoiceWorkspaceModel = 'tts' | typeof TTS3_MODEL | typeof ARK_SEED_AUDIO_MODEL;

export default function VoiceWorkspaceModelMenu({ value, mixing, busy, ttsAvailable, tts3Available, tts3Ready, onChange }: {
  value: VoiceWorkspaceModel;
  mixing: boolean;
  busy: boolean;
  ttsAvailable: boolean;
  tts3Available: boolean;
  tts3Ready: boolean;
  onChange: (value: VoiceWorkspaceModel) => void;
}) {
  const [open,setOpen] = useState(false);
  const wrap=useRef<HTMLDivElement>(null);
  const toggle=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!open) return;
    const onOutside=(event:Event)=>{if(!wrap.current?.contains(event.target as Node)) setOpen(false)};
    document.addEventListener('pointerdown',onOutside);
    document.addEventListener('focusin',onOutside);
    return ()=>{document.removeEventListener('pointerdown',onOutside);document.removeEventListener('focusin',onOutside)};
  },[open]);
  const models = [
    { id: ARK_SEED_AUDIO_MODEL, label: 'Seed Audio 1.5', note: '按描述配音、参考录音与多角色场景', icon: Waves, enabled: true },
    { id: 'tts', label: mixing ? 'Doubao-TTS 1.0' : 'Doubao-TTS 2.0', note: '逐字朗读、长文与双人对话', icon: Mic2, enabled: ttsAvailable },
    { id: TTS3_MODEL, label: 'Seed TTS 3.0', note: tts3Ready ? '表达指令、多语种与方言' : '可试听音色，暂不支持合成', icon: AudioLines, enabled: tts3Available },
  ] as const;
  const current=models.find(m=>m.id===value) ?? models[1];
  return <div ref={wrap} className="vs-model-menu" onKeyDown={e=>{
    if(e.key==='Escape' && open){setOpen(false);toggle.current?.focus()}
  }}>
    <button type="button" ref={toggle} disabled={busy} aria-expanded={open}
      aria-label={'切换模型，当前 '+current.label} onClick={()=>setOpen(!open)}>
      <current.icon size={19} aria-hidden="true"/>{current.label}<ChevronDown size={15} aria-hidden="true"/>
    </button>
    {open && <div className="vs-model-list" role="group" aria-label="配音模型">
      {models.map(m=>
        <button key={m.id} type="button" aria-label={m.label} aria-pressed={m.id===value} disabled={busy || !m.enabled}
          onClick={()=>{if(m.id!==value)onChange(m.id);setOpen(false);toggle.current?.focus()}}>
          <m.icon size={19} aria-hidden="true"/>
          <span><strong>{m.label}</strong><small>{m.enabled ? m.note : '暂时不可用，请选择其他模型'}</small></span>
          {m.id===value&&<Check size={17} aria-hidden="true"/>}
        </button>)}
    </div>}
  </div>;
}
