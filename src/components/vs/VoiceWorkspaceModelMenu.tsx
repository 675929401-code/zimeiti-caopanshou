'use client';

import { Waves } from 'lucide-react';
import { ARK_SEED_AUDIO_MODEL } from '@/lib/vs/seed-audio-config';
import { TTS3_MODEL } from '@/lib/vs/advanced-voice-config';

export type VoiceWorkspaceModel = 'tts' | typeof TTS3_MODEL | typeof ARK_SEED_AUDIO_MODEL;

export default function VoiceWorkspaceModelMenu({ value, mixing, busy, ttsAvailable, tts3Available, onChange }: {
  value: VoiceWorkspaceModel;
  mixing: boolean;
  busy: boolean;
  ttsAvailable: boolean;
  tts3Available: boolean;
  onChange: (value: VoiceWorkspaceModel) => void;
}) {
  const models: Array<{ value: VoiceWorkspaceModel; label: string; available: boolean }> = [
    { value: ARK_SEED_AUDIO_MODEL, label: 'Seed Audio 1.5', available: true },
    { value: 'tts', label: mixing ? 'Doubao-TTS 1.0' : 'Doubao-TTS 2.0', available: ttsAvailable },
  ];
  if (tts3Available) models.push({ value: TTS3_MODEL, label: 'Doubao-TTS 3.0', available: true });
  return (
    <div className="vs-workspace-model-options" role="group" aria-label="配音模型">
      {models.map(model => <button type="button" key={model.value} aria-pressed={value === model.value}
        disabled={busy || !model.available} onClick={() => onChange(model.value)}>
        <Waves size={16} aria-hidden="true" />{model.label}
      </button>)}
    </div>
  );
}
