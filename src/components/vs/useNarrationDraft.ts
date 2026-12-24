'use client';

import { useState, type SetStateAction } from 'react';
import type { VoiceResult } from './VoiceResultList';
import type { SpeechLayout } from '@/lib/vs/seed-audio-prompt';
import type { AudioGenReference, referenceScript } from '@/lib/vs/recording-reference';

function blankNarration() {
  return {
    audioGenText: '', narration: '', audioDirection: '', audioInputMode: 'guided' as 'guided' | 'raw',
    speechLayout: 'auto' as SpeechLayout,
    appliedScene: null as { title: string; id: string; speakerIds: string[] } | null,
    sceneReferenceIndex: 0, audioPromptError: '', audioPromptStatus: '',
    narrationLinks: [] as AudioGenReference[], narrationSpeaker: '',
    narrationVoiceSource: 'prompt' as 'prompt' | 'preset' | 'reference',
    audioOutputCount: 1, audioBatch: null as { key: string; outputs: VoiceResult[] } | null,
  };
}
type Narration = ReturnType<typeof blankNarration>;

// A recording brought in from TTS gets a clean take. Returning to TTS restores
// the independent Seed Audio draft, including its scene, references and batch.
export function useNarrationDraft() {
  const [draft, setDraft] = useState(blankNarration);
  const [saved, setSaved] = useState<Narration | null>(null);
  function field<K extends keyof Narration>(key: K) {
    const write = (change: SetStateAction<Narration[K]>) => setDraft(previous => ({
      ...previous, [key]: typeof change === 'function' ? change(previous[key]) : change,
    }));
    return [draft[key], write] as const;
  }

  function startReference(copy: ReturnType<typeof referenceScript>, recording?: AudioGenReference) {
    if (copy.error) return;
    setSaved(saved ?? draft);
    setDraft({ ...blankNarration(), narration: copy.script, audioGenText: copy.prompt,
      audioInputMode: copy.prompt ? 'raw' : 'guided', narrationLinks: recording ? [recording] : [],
      narrationVoiceSource: recording ? 'reference' : 'prompt' });
  }

  function endReference() {
    if (saved) {
      setDraft(saved);
      setSaved(null);
    }
  }

  return { field, startReference, endReference, temporary: saved !== null };
}
