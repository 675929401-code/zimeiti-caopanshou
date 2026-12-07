'use client';

import { useEffect, useState } from 'react';
import { workbenchUserStorageKey, type WorkbenchIdentity } from '@/lib/workbench-user-storage';
import { isArkAudioTask, type ArkAudioTask } from '@/lib/vs/advanced-voice-config';

type Completion = { result: Record<string, unknown> } | { error: string };
type PendingAttempt = { id: string; task?: ArkAudioTask };
const validId = /^[A-Za-z0-9._:-]{8,128}$/u;

function readPendingAttempt(key: string): PendingAttempt | null {
  const recorded = localStorage.getItem(key);
  if (!recorded) return null;
  if (validId.test(recorded)) return { id: recorded };
  try {
    const { id, task } = JSON.parse(recorded);
    if (typeof id === 'string' && validId.test(id) && isArkAudioTask(task)) return { id, task };
  } catch {
    return null;
  }
  return null;
}

export function useVoiceMediaRecovery(identity: WorkbenchIdentity) {
  const key = workbenchUserStorageKey('voice-media-pending', identity.userId);
  const [attempt, setAttempt] = useState<PendingAttempt | null>(null);
  const pending = attempt?.id || '';
  const [completion, setCompletion] = useState<Completion | null>(null);

  useEffect(() => {
    setAttempt(readPendingAttempt(key));
  }, [key]);

  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let missing = 0;
    const finish = (value: Completion) => {
      if (readPendingAttempt(key)?.id === pending) localStorage.removeItem(key);
      setAttempt(current => current?.id === pending ? null : current);
      setCompletion(value);
    };
    async function poll() {
      if (controller.signal.aborted) return;
      try {
        const query = new URLSearchParams({ clientRequestId: pending, phase: 'seed-audio', scope: 'workspace' });
        const response = await fetch('/api/voice/generation-status?' + query, {
          cache: 'no-store', headers: { Authorization: 'Bearer ' + identity.token },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 404) {
          if (++missing >= 8) return finish({ error: '暂未找到提交记录，请在生成历史中核对。' });
        } else if (response.status === 401 || response.status === 403) {
          return finish({ error: '请重新登录后从生成历史查看任务。' });
        } else if (response.ok) {
          const { data } = await response.json();
          if (controller.signal.aborted) return;
          missing = 0;
          if (data?.state === 'completed' && data.response?.data) return finish({ result: data.response.data });
          if (data?.state === 'refunded') return finish({ error: '音频任务未完成，积分已退回。' });
          if (data?.state === 'failed_unknown' || data?.state === 'recovery_required') {
            return finish({ error: '任务已保存在生成历史，结果和费用仍待核对。' });
          }
        }
      } catch {
        // An intermittent connection doesn't discard the stored request.
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 4000);
    }
    timer = setTimeout(poll, 1600);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [key, pending, identity.token]);

  function trackAttempt(clientRequestId: string, task: ArkAudioTask) {
    const pending = { id: clientRequestId, task };
    localStorage.setItem(key, JSON.stringify(pending));
    setCompletion(null);
    setAttempt(pending);
  }

  function untrackAttempt(clientRequestId: string) {
    if (readPendingAttempt(key)?.id === clientRequestId) localStorage.removeItem(key);
    setAttempt(current => current?.id === clientRequestId ? null : current);
  }

  return { pending, pendingTask: attempt?.task, completion, trackAttempt, untrackAttempt };
}
