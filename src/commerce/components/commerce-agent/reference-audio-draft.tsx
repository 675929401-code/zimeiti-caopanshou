'use client';

import { useState } from 'react';
import { draftAudioCues, type ReferenceAudioSuggestion } from '../../shared/reference-copy';
import { api } from './runtime-ui';

export function ReferenceAudioDraft({projectId, assetId, duration, disabled, hasCopy, onCopy}: {
  projectId: string;
  assetId: string;
  duration: number;
  disabled: boolean;
  hasCopy: boolean;
  onCopy: (text: string) => void;
}) {
  const [suggestion, setSuggestion] = useState<ReferenceAudioSuggestion>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const draft = suggestion ? draftAudioCues(suggestion, duration) : '';

  async function recognize() {
    setError('');
    setWorking(true);
    try {
      const result = await api<ReferenceAudioSuggestion>('/api/commerce/studio/captions', {
        action: 'recognize-reference', projectId, assetId, highlight: '',
      });
      if (result.sourceAssetId !== assetId) throw Error('参考视频已更换，请重新识别');
      setSuggestion(result);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setWorking(false);
    }
  }

  return <section aria-label="原片声音识别">
    <button type="button" disabled={disabled || working} onClick={() => void recognize()}>
      {working ? '正在识别原片声音…' : '识别口播和配乐'}
    </button>
    {error && <p role="alert">{error}。可以试听后手动填写。</p>}
    {suggestion && <>
      <p role="status">
        {suggestion.speech.status === 'suggested' ? '已找到疑似口播。' :
          suggestion.speech.status === 'unavailable' ? '口播转写暂不可用。' : '未找到足够清晰的口播。'}
        {suggestion.music.status === 'suggested' ? '已标出疑似配乐区间。' :
          suggestion.music.status === 'unavailable' ? '配乐识别暂不可用。' : '配乐待试听确认。'}
      </p>
      {draft && <>
        <textarea aria-label="声音识别建议" readOnly rows={4} value={draft}/>
        <button type="button" disabled={disabled || hasCopy || working} onClick={() => onCopy(draft)}>填入待核对</button>
        <small>{hasCopy ? '已有原文，请按需复制建议并手动合并。' : '请先试听并修正文字和时间，再保存或拆解。'}</small>
      </>}
    </>}
  </section>;
}
