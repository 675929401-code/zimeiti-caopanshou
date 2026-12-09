/**
 * 纯文本提示词区块提取：把「段落 N → 生图 Prompt / 视频 Prompt」的普通段落
 * 解析成结构化分段。只做文本读取，不做质量判断、不生成、不扣费。
 */
export interface PlainPromptSection {
  index: number;
  narration: string;
  imagePrompt: string;
  videoPrompt: string;
}

const IMAGE_LABEL = /^(?:\*\*)?\s*(?:#{1,6}\s*)?(?:生图|图片|图像|分镜图|storyboard\s*image)\s*(?:Prompt|提示词)(?:\*\*)?\s*[:：]?\s*$/iu;
const VIDEO_LABEL = /^(?:\*\*)?\s*(?:#{1,6}\s*)?(?:图生视频|视频|video)\s*(?:Prompt|提示词)(?:\*\*)?\s*[:：]?\s*$/iu;
const SEGMENT_HEADING = /^(?:\*\*)?\s*(?:#{1,6}\s*)?(?:段落|分段|第)\s*(\d+)\s*(?:段)?(?:\*\*)?\s*[｜|:：\-—]?\s*(.*)$/u;
const ASSET_HEADING = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*视觉资产\s*\d*\s*[:：]?\s*(.*)$/u;
const SKIP_LINE = /^(?:模式|风格|画幅|时长|比例|说明|备注)\s*[:：]/u;

function clean(value: string): string {
  return value.trim().replace(/^\*\*|\*\*$/gu, '').replace(/^#+\s*/u, '').trim();
}
function narrationOf(raw: string): string {
  const text = clean(raw).replace(/^[:：\-—\s]+/u, '');
  return text.match(/^【([^】]+)】/u)?.[1]?.trim() ?? text.replace(/^原文(?:案)?\s*[:：]\s*/u, '').replace(/^【|】$/gu, '').trim();
}

export function extractPlainPromptSections(text: string): PlainPromptSection[] | null {
  if (!text || text.length > 500000 || text.includes('```')) return null;
  const sections: PlainPromptSection[] = [];
  let index = 0;
  let kind: 'image' | 'video' | null = null;
  let inAsset = false;
  let imageBuffer: string[] = [];
  let videoBuffer: string[] = [];
  let narration = '';
  const flush = () => {
    if (index < 1) { imageBuffer = []; videoBuffer = []; return; }
    const image = imageBuffer.join('\n').trim();
    const video = videoBuffer.join('\n').trim();
    if (!image || !video) { imageBuffer = []; videoBuffer = []; return; }
    sections.push({ index, narration, imagePrompt: image, videoPrompt: video });
    imageBuffer = [];
    videoBuffer = [];
  };
  let inFence = false;
  for (const rawLine of text.split(/\r\n?|\n/u)) {
    const line = rawLine.trim();
    if (/^(?:\x60{3,}|~{3,})/u.test(line)) { inFence = !inFence; continue; }
    if (inFence) { if (kind === 'image') imageBuffer.push(line); else if (kind === 'video') videoBuffer.push(line); continue; }
    if (!line) {
      if (kind === 'image') imageBuffer.push('');
      else if (kind === 'video') videoBuffer.push('');
      continue;
    }
    if (!inAsset && !IMAGE_LABEL.test(line) && !VIDEO_LABEL.test(line)) {
      const segment = line.match(SEGMENT_HEADING);
      if (segment) {
        flush();
        index = Number(segment[1]);
        narration = narrationOf(segment[2] ?? '');
        kind = null;
        continue;
      }
      const asset = line.match(ASSET_HEADING);
      if (asset) {
        flush();
        inAsset = true;
        kind = null;
        continue;
      }
    }
    if (inAsset) {
      if (IMAGE_LABEL.test(line) || VIDEO_LABEL.test(line) || SEGMENT_HEADING.test(line)) inAsset = false;
      else continue;
    }
    if (IMAGE_LABEL.test(line)) { kind = 'image'; imageBuffer = []; continue; }
    if (VIDEO_LABEL.test(line)) { kind = 'video'; videoBuffer = []; continue; }
    if (SKIP_LINE.test(line) && !kind) continue;
    if (kind === 'image') imageBuffer.push(line);
    else if (kind === 'video') videoBuffer.push(line);
  }
  flush();
  if (!sections.length) return null;
  return sections.sort((a, b) => a.index - b.index);
}
