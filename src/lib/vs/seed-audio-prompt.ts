/** Seed Audio accepts one prompt. Keep the spoken lines separate from production directions. */
export type SpeechLayout = 'auto' | 'single' | 'dual';
type Speaker = 1 | 2;
type SpeechTurn = { speaker: Speaker; text: string };
export type SpeechPerformance = { delivery: string; rhythm: string; ambience: string };
export type SpeechPlan = SpeechPerformance & {
  layout?: 'single' | 'dual';
  turns?: { speaker: Speaker; end: number }[];
};
export const SPEECH_WAND_INPUT_LIMIT = 9_000;
export const SPEECH_WAND_LAYOUTS = ['auto', 'single', 'dual'] as const;
const PERFORMANCE_START = '【表演优化】\n';
const ORIGINAL_START = '\n\n【原提示词】\n';

export function buildNarratedAudioPrompt(script: string, direction: string): string {
  const spoken = script.trim();
  if (!spoken) return '';
  const instructions = direction.trim() || '自然、清晰地旁白，语速适中，无背景音乐。';
  return `声音要求：${instructions}\n只朗读以下口播原文：\n“${spoken}”`;
}

export function unwrapSpeechPerformance(prompt: string): string {
  const boundary = prompt.indexOf(ORIGINAL_START);
  return prompt.startsWith(PERFORMANCE_START) && boundary >= 0
    ? prompt.slice(boundary + ORIGINAL_START.length) : prompt;
}

export function isStructuredSpeechPrompt(prompt: string): boolean {
  return prompt.startsWith(PERFORMANCE_START) ||
    /^(?:只朗读|声音要求[：:]|(?:\[[^\n\]]+\]\s*)?角色\s*[1-6][：:（(])/mu.test(prompt) && /[“「"]/u.test(prompt);
}

export function speechUnits(script: string): string[] {
  const units = script.match(/[^\r\n]*?(?:[。！？!?]+[”」"]*|\r?\n|$)/gu)
    ?.filter(part => part.trim()) ?? [];
  if (units.length <= 160) return units;
  const width = Math.ceil(units.length / 160);
  return Array.from({ length: Math.ceil(units.length / width) }, (_, index) =>
    units.slice(index * width, (index + 1) * width).join(''));
}

function labeledTurns(script: string, allowNamedSpeakers: boolean): SpeechTurn[] | undefined {
  const lines = script.split(/\r?\n/u).filter(line => line.trim());
  const genericRole = /^\s*(角色\s*[12一二]|[ABab甲乙]|主持人|嘉宾|说话人\s*[12]|Speaker\s*[AB12])[：:]\s*(.+?)\s*$/iu;
  const namedRole = /^\s*(\p{L}[\p{L}\p{M}\p{N} ·._'-]{0,23})[：:]\s*(.+?)\s*$/u;
  const matches = lines.map(line => genericRole.exec(line) ?? (allowNamedSpeakers ? namedRole.exec(line) : null));
  if (matches.some(match => !match)) return;
  const labels = [...new Set(matches.map(match => match?.[1].toLowerCase().replace(/\s/gu, '')))];
  if (labels.length !== 2) return;
  return matches.flatMap(match => match ? [{
    speaker: labels.indexOf(match[1].toLowerCase().replace(/\s/gu, '')) === 0 ? 1 : 2,
    text: match[2].replace(/^(?:“([^”]+)”|「([^」]+)」|"([^"]+)")$/u, (_full, chinese, corner, ascii) =>
      chinese ?? corner ?? ascii),
  }] : []);
}

function plannedTurns(units: string[], turns: SpeechPlan['turns']): SpeechTurn[] | undefined {
  if (!turns?.length || turns.at(-1)?.end !== units.length || new Set(turns.map(turn => turn.speaker)).size !== 2) return;
  let start = 0;
  const result: SpeechTurn[] = [];
  for (const {speaker, end} of turns) {
    if (end <= start || end > units.length) return;
    result.push({ speaker, text: units.slice(start, end).join('').trim() });
    start = end;
  }
  return result;
}

function quotedSpeech(text: string): string {
  return text.includes('”') ? `「${text}」` : `“${text}”`;
}

export function buildOptimizedSpeechPrompt(
  script: string,
  direction: string,
  mode: SpeechLayout,
  referenceCount: number,
  plan: SpeechPlan,
  source: 'draft' | 'prompt',
) {
  const performance = `表演：${plan.delivery}\n节奏：${plan.rhythm}\n声音与收尾：${plan.ambience}`;
  if (source === 'prompt') {
    return { prompt: PERFORMANCE_START + performance + ORIGINAL_START + unwrapSpeechPerformance(script),
      layout: 'existing' as const, inferred: false };
  }
  const units = speechUnits(script);
  const recognized = mode === 'single' ? undefined : labeledTurns(script, mode === 'dual' || plan.layout === 'dual');
  const proposed = mode !== 'single' && (mode === 'dual' || plan.layout === 'dual') ? plannedTurns(units, plan.turns) : undefined;
  const lines = script.split(/\r?\n/u).filter(line => line.trim());
  const fallback = lines.length >= 2 ? lines : units;
  const obviousExchange = lines.length >= 2 && lines.length <= 16
    && lines.every((line, index) => /[？?][”」"]?\s*$/u.test(line) === (index % 2 === 0));
  const usedFallback = !recognized && !proposed && (mode === 'dual' || (mode === 'auto' && obviousExchange)) && fallback.length >= 2;
  const turns = recognized ?? proposed ?? (usedFallback ? fallback.map((text, index): SpeechTurn => ({
    speaker: index % 2 === 0 ? 1 : 2, text: text.trim(),
  })) : undefined);
  if (mode === 'dual' && !turns) return { prompt: '', layout: 'dual' as const, inferred: false };
  const guidance = [direction.trim(), performance].filter(Boolean).join('\n');
  if (!turns) {
    const spoken = lines.map(line => quotedSpeech(line.trim())).join('\n');
    return { prompt: ['声音要求：' + guidance,
      referenceCount ? '说话人的音色以 @音频1 为准。' : '', '按顺序完整朗读引号内的原文。', spoken].filter(Boolean).join('\n'),
    layout: 'single' as const, inferred: false };
  }
  const mapping = referenceCount >= 2 ? '角色1参考 @音频1，角色2参考 @音频2。'
    : referenceCount === 1 ? '仅角色1参考 @音频1，角色2按声音描述配音。' : '';
  const dialogue = turns.map(turn => `角色${turn.speaker}：${quotedSpeech(turn.text.replace(/\r?\n/gu, ' '))}`).join('\n');
  return { prompt: ['声音要求：' + guidance, mapping,
    '以下为双人对话。按角色及顺序朗读引号内的台词，角色名和声音说明不朗读。', dialogue].filter(Boolean).join('\n'),
  layout: 'dual' as const, inferred: usedFallback };
}

export function applyPresetAudioVoice(prompt: string, firstRoleOnly = false): string {
  if (!prompt.trim()) return '';
  const direction = firstRoleOnly
    ? '仅角色1的音色参考 @音频1，其余角色按各自的声音描述演绎。'
    : '说话人的音色以 @音频1 为准。';
  return `${direction}\n${prompt}`;
}
