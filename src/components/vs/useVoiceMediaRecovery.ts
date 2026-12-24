'use client';

import { useEffect, useState } from 'react';
import { clearBrowserClientAttempt } from '@/lib/browser-client-attempt';
import { workbenchUserStorageKey, type WorkbenchIdentity } from '@/lib/workbench-user-storage';
import { isArkAudioTask, type ArkAudioTask } from '@/lib/vs/advanced-voice-config';

type Completion = { result: Record<string, unknown> } | { error: string };
type RecoveryTask = ArkAudioTask | 'describe';
type SceneDraft = {
  scene: { id: string; title: string; speakerIds: string[] };
  text: string;
  role: number;
  wallet: 'cash' | 'credits';
  source?: 'prompt'|'preset';
};
type NarrationDraft = {
  kind: 'narration';
  input: 'guided' | 'raw';
  text: string;
  direction: string;
  layout: 'auto' | 'single' | 'dual';
  source: 'prompt' | 'preset' | 'reference';
  speaker: string;
};
type SpeechDraft = {
  mode: 'single' | 'long-text' | 'dual';
  text: string;
  text2: string;
  tts3: boolean;
  speaker: string;
  speaker2: string;
  name: string;
  estimateMs: number;
};
type PendingAttempt = { id: string; task?: RecoveryTask; startedAt?: number; speech?: SpeechDraft };

function validStart(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= Date.now() ? value : undefined;
}

function shortText(value: unknown, limit = 256) {
  return typeof value === 'string' && value.length <= limit;
}

// Synchronous speech waits for its POST. Only a reloaded tab needs to poll the same order.
function readSpeech(key: string): PendingAttempt | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key + ':speech') || 'null');
    const s = saved?.speech;
    if (!s || typeof saved.id !== 'string' || !validId.test(saved.id)
      || !['single', 'long-text', 'dual'].includes(s.mode) || typeof s.tts3 !== 'boolean'
      || !shortText(s.text, 12000) || !shortText(s.text2, 5000) || !shortText(s.name, 512)
      || !shortText(s.speaker) || !shortText(s.speaker2)
      || !Number.isFinite(s.estimateMs) || s.estimateMs < 1800 || s.estimateMs > 85000) return null;
    return { id: saved.id, startedAt: validStart(saved.startedAt), speech: s };
  } catch { return null; }
}

function restoreScene(key: string, attempt: PendingAttempt | null): SceneDraft | NarrationDraft | null {
  if (attempt?.task !== 'describe') return null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key + ':scene') || 'null');
    if (saved?.kind === 'narration') {
      if (saved.id !== attempt.id || !shortText(saved.text, 10000) || !shortText(saved.direction, 10000)
        || !['guided', 'raw'].includes(saved.input) || !['auto', 'single', 'dual'].includes(saved.layout)
        || !['prompt', 'preset', 'reference'].includes(saved.source) || !shortText(saved.speaker)) return null;
      return saved;
    }
    const ids: unknown = saved?.scene?.speakerIds;
    if (saved?.id !== attempt.id || typeof saved.text !== 'string' || saved.text.length > 10000
      || typeof saved.scene?.title !== 'string' || typeof saved.scene?.id !== 'string'
      || !Array.isArray(ids) || ids.length > 6 || ids.some(id => typeof id !== 'string' || !id || id.length > 256)
      || (saved.source !== undefined && !['prompt','preset'].includes(saved.source))
      || (saved.source !== 'prompt' && !ids.length)
      || !Number.isInteger(saved.role) || saved.role < 0 || saved.role >= Math.max(1,ids.length)
      || !['cash', 'credits'].includes(saved.wallet)) return null;
    return saved;
  } catch { return null; }
}
function dropDraft(key: string, id: string, kind: 'scene' | 'speech') {
  try {
    const marker = key + ':' + kind;
    if (JSON.parse(sessionStorage.getItem(marker) || 'null')?.id === id) sessionStorage.removeItem(marker);
  } catch { /* Recovery by server request ID remains available. */ }
}
const validId = /^[A-Za-z0-9._:-]{8,128}$/u;

function readPendingAttempt(key: string): PendingAttempt | null {
  const recorded = localStorage.getItem(key);
  if (!recorded) return null;
  if (validId.test(recorded)) return { id: recorded };
  try {
    const { id, task, startedAt } = JSON.parse(recorded);
    if (typeof id === 'string' && validId.test(id) && (isArkAudioTask(task) || task === "describe")) return { id, task, startedAt: validStart(startedAt) };
  } catch {
    return null;
  }
  return null;
}

export function useVoiceMediaRecovery(identity: WorkbenchIdentity, restoreSpeech = false) {
  const key = workbenchUserStorageKey('voice-media-pending', identity.userId);
  const [attempt, setAttempt] = useState<PendingAttempt | null>(null);
  const pending = attempt?.id || '';
  const [restoredScene, setRestoredScene] = useState<SceneDraft | NarrationDraft | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [completion, setCompletion] = useState<Completion | null>(null);

  useEffect(() => {
    const stored = (restoreSpeech && readSpeech(key)) || readPendingAttempt(key);
    setRestoredScene(restoreScene(key, stored));
    setAttempt(stored);
  }, [key, restoreSpeech]);

  const speech = attempt?.speech;
  useEffect(() => {
    if (!pending) return;
    setDisconnected(false);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let missing = 0;
    const finish = (value: Completion) => {
      if (readPendingAttempt(key)?.id === pending) localStorage.removeItem(key);
      dropDraft(key, pending, speech ? 'speech' : 'scene');
      setAttempt(current => current?.id === pending ? null : current);
      setCompletion(value);
    };
    async function poll() {
      if (controller.signal.aborted) return;
      try {
        const phase = !speech ? 'seed-audio' : speech.mode === 'dual' ? 'dual' : 'tts';
        const query = new URLSearchParams({ clientRequestId: pending, phase, scope: 'workspace' });
        const response = await fetch('/api/voice/generation-status?' + query, {
          cache: 'no-store', headers: { Authorization: 'Bearer ' + identity.token },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        });
        if (controller.signal.aborted) return;
        if (!response.ok) setDisconnected(response.status !== 404);
        if (response.status === 404) {
          if (++missing >= 8) return finish({ error: '没有查到这笔任务。已保留当前输入，请检查生成历史后再提交。' });
        } else if (response.status === 401 || response.status === 403) {
          return finish({ error: '请重新登录后从生成历史查看任务。' });
        } else if (response.ok) {
          const { data } = await response.json();
          if (controller.signal.aborted) return;
          if (data?.clientRequestId !== pending || data.phase !== phase) throw new Error('ORDER_MISMATCH');
          setDisconnected(false);
          missing = 0;
          if (speech && (data?.state === 'completed' || data?.state === 'refunded')) {
            clearBrowserClientAttempt(workbenchUserStorageKey('voice-workspace:' + speech.mode, identity.userId), pending);
          }
          if (data.state === 'completed') {
            if (!data.response?.data) return finish({ error: '任务已完成，暂时无法读取音频，请从历史记录重试播放。' });
            return finish({ result: { ...data.response.data, generationId: data.generationId || data.response.data.generationId } });
          }
          if (data?.state === 'refunded') return finish({ error: '音频任务未完成，本次未收费。' });
          if (data?.state === 'failed_unknown' || data?.state === 'recovery_required') {
            return finish({ error: '任务已保存在生成历史，结果和费用仍待核对。' });
          }
        }
      } catch {
        if (!controller.signal.aborted) setDisconnected(true);
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, speech ? 1800 : 4000);
    }
    timer = setTimeout(poll, speech ? 650 : 1600);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [key, pending, identity.token, identity.userId, speech]);

  function cacheSpeech(id: string, draft?: SpeechDraft) {
    if (!draft) return dropDraft(key, id, 'speech');
    try {
      sessionStorage.setItem(key + ':speech', JSON.stringify({id, startedAt: Date.now(), speech: draft}));
    } catch { /* Playback and submission work without session storage. */ }
  }

  function trackAttempt(clientRequestId: string, task: RecoveryTask, draft?: SceneDraft | NarrationDraft) {
    const pending = { id: clientRequestId, task, startedAt: Date.now() };
    localStorage.setItem(key, JSON.stringify(pending));
    try {
      if (draft) sessionStorage.setItem(key + ':scene', JSON.stringify({ ...draft, id: clientRequestId }));
      else sessionStorage.removeItem(key + ':scene');
    } catch { /* Draft caching must not interrupt an accepted task. */ }
    setRestoredScene(null);
    setCompletion(null);
    setAttempt(pending);
  }

  function untrackAttempt(clientRequestId: string) {
    if (readPendingAttempt(key)?.id === clientRequestId) localStorage.removeItem(key);
    dropDraft(key, clientRequestId, 'scene');
    setAttempt(current => current?.id === clientRequestId ? null : current);
  }

  return { pending, pendingStartedAt: attempt?.startedAt, speech, cacheSpeech, restoredScene, disconnected: Boolean(pending) && disconnected, pendingTask: attempt?.task, completion, trackAttempt, untrackAttempt };
}
