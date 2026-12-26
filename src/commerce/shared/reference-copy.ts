export const beatRoles = {
  hook: '开场钩子', problem: '用户痛点', demonstration: '商品演示', proof: '卖点依据',
  turn: '转折', action: '行动引导', context: '场景铺垫',
} as const;

export const rewriteAngles = { problem: '从用户困扰切入', demonstration: '从商品演示切入', scene: '从使用场景切入' } as const;
export type RewriteAngle = keyof typeof rewriteAngles;
export const angleKeys = Object.keys(rewriteAngles) as RewriteAngle[];
export const angleTitles: Record<RewriteAngle,string> = {
  problem: '需求切入', demonstration: '商品演示', scene: '场景种草',
};
export const angleBriefs: Record<RewriteAngle,string> = {
  problem: '先呈现使用者遇到的具体困扰，再用可见细节回应，避免夸大效果。',
  demonstration: '让商品动作直接入画，从整体到关键细节，用画面说明用途。',
  scene: '从一个具体的生活场景开始，让人物在自然的使用过程中带出商品。',
};

export function checkedAngles(input:unknown): RewriteAngle[] {
  if (!Array.isArray(input) || input.length < 2 || input.length > angleKeys.length ||
      input.some(key => typeof key !== 'string' || !Object.hasOwn(rewriteAngles,key)) ||
      new Set(input).size !== input.length) throw Error('请选 2 至 3 个不同的创作角度');
  return [...input];
}
export const copyCueLabels = { spoken: '口播', subtitle: '字幕', music: '配乐', effect: '音效' } as const;
export type CopyCue = { id: string; start: number; end: number; text: string; source: keyof typeof copyCueLabels };
export type ReferenceAudioSuggestion = {
  sourceAssetId: string;
  speech: {status: 'suggested' | 'uncertain' | 'unavailable'; rows: {start: number; end: number; text: string}[]};
  music: {status: 'suggested' | 'uncertain' | 'unavailable'; ranges: {start: number; end: number}[]};
};
export type SemanticBeat = {
  shotIndex: number;
  role: keyof typeof beatRoles;
  explanation: string;
  cueIds: string[];
  frameIds: string[];
};
type Shot = { start: number; end: number; frameIds: string[] };

// Each line is attached to the current source video and confirmed by its user.
export function parseCopyCues(input: string, duration: number): CopyCue[] {
  if (typeof input !== 'string' || input.length > 6000 || !Number.isFinite(duration) || duration <= 0) throw Error('原文长度或视频时长无效');
  const rows = input.split(/\r?\n/).filter(line => line.trim());
  if (rows.length > 80) throw Error('每段视频最多保存 80 条原文');
  return rows.map((line, index) => {
    const match = /^\s*(\d+(?:\.\d{1,3})?)\s*[-–—]\s*(\d+(?:\.\d{1,3})?)\s*[|｜]\s*(口播|字幕|配乐|音效)\s*[|｜]\s*(.+?)\s*$/u.exec(line);
    const start = Number(match?.[1]), end = Number(match?.[2]);
    if (!match || end <= start || end > duration + 0.001 || !match[4].trim()) throw Error(`第 ${index + 1} 行需要有效的起止秒数、来源和原文，时间不能超过原片`);
    const source = (Object.keys(copyCueLabels) as CopyCue['source'][]).find(key => copyCueLabels[key] === match[3])!;
    return { id: `c${index + 1}`, start, end, source, text: match[4].trim() };
  });
}

export function draftAudioCues(suggestion: ReferenceAudioSuggestion, duration: number) {
  const endOfVideo = Math.floor(duration * 1000) / 1000;
  const rows = [
    ...suggestion.speech.rows.map(row => ({...row, label: copyCueLabels.spoken})),
    ...suggestion.music.ranges.map(row => ({...row, label: copyCueLabels.music, text: '此段有配乐'})),
  ].sort((a, b) => a.start - b.start);
  const draft: string[] = [];
  let length = 0;
  for (const row of rows) {
    const start = Math.max(0, Number(row.start.toFixed(3)));
    const end = Math.min(endOfVideo, Number(row.end.toFixed(3)));
    const body = row.text.replace(/\s+/gu, ' ').trim();
    if (!(end > start) || !body) continue;
    const cue = `${start}-${end} | ${row.label} | ${body}`;
    if (length + cue.length + 1 > 6000 || draft.length >= 80) break;
    draft.push(cue);
    length += cue.length + 1;
  }
  return draft.join('\n');
}

export function validateSemanticBeats(raw: unknown, shots: Shot[], cues: CopyCue[]): SemanticBeat[] {
  if (!Array.isArray(raw) || raw.length > 64) throw Error('语义拆解需要分段列表');
  const ids = (value: unknown, allowed: string[]) => {
    if (!Array.isArray(value) || value.length > 80 || value.some(id => typeof id !== 'string' || !allowed.includes(id)) || new Set(value).size !== value.length) throw Error('语义引用必须属于对应时段');
    return value as string[];
  };
  return raw.map(row => {
    if (!row || !Number.isInteger(row.shotIndex) || !Object.hasOwn(beatRoles, row.role)) throw Error('语义标签或镜头编号无效');
    const shot = shots[row.shotIndex];
    if (!shot || typeof row.explanation !== 'string' || !row.explanation.trim() || row.explanation.length > 500) throw Error('每段判断须关联镜头并说明理由');
    const cueIds = ids(row.cueIds, cues.filter(cue => cue.start < shot.end && cue.end > shot.start).map(cue => cue.id));
    const frameIds = ids(row.frameIds, shot.frameIds);
    if (!cueIds.length && !frameIds.length) throw Error('语义判断缺少可回看的原文或画面证据');
    return { shotIndex: row.shotIndex, role: row.role as SemanticBeat['role'], explanation: row.explanation.trim(), cueIds, frameIds };
  });
}
