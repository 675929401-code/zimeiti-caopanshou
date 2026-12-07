export const VOICE_DUBBING_SUBTITLE_LIMIT = 128 * 1024;

const SRT_TIMELINE = /^(\d{2}):([0-5]\d):([0-5]\d),(\d{3})[ \t]+-->[ \t]+(\d{2}):([0-5]\d):([0-5]\d),(\d{3})$/u;
const MAX_CUE_MS = 15_000;
const MAX_VIDEO_MS = 360_000;

function toMilliseconds(hours: string, minutes: string, seconds: string, millis: string) {
  return ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 + Number(millis);
}

export function readDubbingSubtitle(bytes: Uint8Array) {
  if (!bytes.byteLength || bytes.byteLength > VOICE_DUBBING_SUBTITLE_LIMIT) throw new Error('请上传 128 KB 以内的 SRT 字幕。');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/gu, '\n').trim();
  } catch {
    throw new Error('字幕须使用 UTF-8 编码。');
  }
  if (!text || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) throw new Error('请选择有效的 SRT 字幕。');
  let previousEnd = 0;
  const cues = text.split(/\n[ \t]*\n+/u);
  for (const [index, cue] of cues.entries()) {
    const [sequence, timeline, ...lines] = cue.split('\n');
    const match = SRT_TIMELINE.exec(timeline?.trim() ?? '');
    const label = '第 ' + (index + 1) + ' 条字幕';
    if (sequence?.trim() !== String(index + 1) || !match || !lines.some(line => line.trim())) {
      throw new Error(label + '须包含连续序号、SRT 时间轴和台词。');
    }
    const start = toMilliseconds(match[1], match[2], match[3], match[4]);
    const end = toMilliseconds(match[5], match[6], match[7], match[8]);
    if (start < previousEnd || end <= start) throw new Error(label + '的时间段无效或与上一条重叠。');
    if (end - start > MAX_CUE_MS) throw new Error(label + '的时长不能超过 15 秒。');
    if (end > MAX_VIDEO_MS) throw new Error(label + '超出 360 秒的视频上限。');
    previousEnd = end;
  }
  return { text: text + '\n', endSeconds: previousEnd / 1000, cueCount: cues.length };
}
