import type { VideoTaskTransferPayload } from './video-task-transfer';

// Match the shape of the current answer. No agent ID, name or administrator
// setting is needed to add another text-to-video assistant.
const heading = /^(?:(?:段落|分段|片段|segment|part)\s*[\[【]?(\d+)[\]】]?|第\s*(\d+)\s*段)(?=[\s｜|＋+【:：—-]|$)[\s｜|＋+:：—-]*(.*)$/iu;
const videoLabel = /^(?:【|\[)?(?:(?:文生视频|图生视频|视频|text[- ]to[- ]video|video)\s*(?:提示词|prompt)|提示词|prompt)\s*(?:#?\s*(\d+))?(?:】|\])?(?:\s*[:：]\s*(.*)|\s*)$/iu;
const imageLabel = /^(?:文生图|生图|图片|图像|分镜图|三视图生图|image)\s*(?:提示词|prompt)/iu;
const fenceLine = /^(\x60{3,}|~{3,})(.*)$/u;
const direction = /镜头|画面|运镜|移动|推近|拉远|特写|慢动作|航拍|摄像机|摄影机|camera|shot|cinematic|tracking|pan[s ]|zoom/iu;
const invitation = /^(?:你好|您好|请(?:先)?(?:粘贴|输入|提供|选择|上传|发送|告诉我)|请问|你想|我可以帮|please (?:paste|enter|provide|select))/iu;

export function isVideoIntakeQuestion(text: string) {
  return !/[\r\n]/u.test(text.trim()) && invitation.test(text.trim());
}

// Only the explicit menu action may treat an unlabeled prose answer as one
// draft. Automatic discovery, code, assistant questions and assets stay out.
export function isSingleTextVideoDraft(text: string) {
  const value = text.trim();
  return value.length >= 4 && !invitation.test(value)
    && !/[?？]$|^\s*(?:[#{[<]|(?:\d+)[.、)）]|(?:生图|图像|分镜图|参考图|图片|图生视频|文生图|角色设定|原文案|旁白|脚本|说明|image\s*prompt)\s*[:：])/imu.test(value)
    && !/https?:\/\/|!\[|[{}]|\x60{3}|~~~|提示词\s*[:：]?\s*$|(?:请|需要)(?:先)?(?:粘贴|提供|选择|输入|上传)/iu.test(value)
    && /[\p{Script=Han}]{2}|[A-Za-z]{2,}\s+[A-Za-z]{2,}/u.test(value);
}

function normalizeOrdinal(label: string) {
  return label.replace(/^((?:第|段落|分段|片段|(?:文生视频|图生视频|视频)?提示词)\s*)([一二三四五六七八九十]{1,3})(?=段|[:：＋｜\s]|$)/u,
    (raw, prefix: string, ordinal: string) => {
      if (!/^(?:[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])$/u.test(ordinal)) return raw;
      const n = (v: string) => '零一二三四五六七八九'.indexOf(v);
      const [tens, units] = ordinal.split('十');
      return prefix + (units === undefined ? n(tens) : (tens ? n(tens) : 1) * 10 + n(units));
    });
}

type Segment = { order: number; title: string; body: string[]; block?: number; labeled?: boolean; prose?: string[] };
/** undefined delegates unmarked/mixed replies to the standard Markdown reader.
 * null means we recognized a broken series. Never renumber the surviving rows. */
export function readSegmentedVideoTransfer(text: string, selectedBlock?: number, expectedText?: string): VideoTaskTransferPayload | null | undefined {
  const rows: Segment[] = [];
  let row: Segment | undefined;
  let field: 'metadata' | 'image' | 'video' | 'done' = 'metadata';
  let numbered = false;
  let fence = '';
  let blockIndex = -1;
  let broken = false;
  let sawImage = false;
  let hasHeading = false;
  let orderedList = false;
  let listIntro = false;
  const standaloneList = /^\s*\d+[.、)）](?!\d)/u.test(text) && !/\x60{3}|~~~|(?:生图|图像|图片|参考图|image)\s*(?:提示词|prompt)/iu.test(text);
  const start = (order: number, title: string) => {
    if (order !== rows.length + 1) broken = true;
    if (order > 40 || rows.length >= 40) throw Error('视频制作一次最多接收 40 段，请将原文分批处理。');
    row = { order, title, body: [] };
    rows.push(row);
  };
  for (const line of text.split(/(?<=\n)/u)) {
    const trimmed = line.trim();
    const marker = trimmed.match(fenceLine);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
        fence = '';
        if (field === 'video') field = 'done';
      } else if (row && field === 'video') row.body.push(line);
      continue;
    }
    if (marker) {
      fence = marker[1]; blockIndex++;
      if (!row || field === 'image') continue;
      if (!/^(?:text|txt|plaintext|prompt)?$/iu.test(marker[2].trim()) || field === 'done' || row.body.join('').trim()) broken = true;
      row.block = blockIndex; field = 'video';
      continue;
    }
    const label = normalizeOrdinal(trimmed.replace(/^#{1,6}\s*/u, '').replace(/\*\*/gu, ''));
    const segment = label.match(heading);
    const list = label.match(/^(\d+)[.、)）](?!\d)\s*(.+)$/u);
    const inline = segment?.[3] ?? list?.[2] ?? label;
    const video = inline.match(videoLabel);
    const intro = !hasHeading && rows.length === 1 && row?.labeled && !row.body.join('').trim() && row.block === undefined;
    const isList = list && (standaloneList || video || intro || orderedList || (!hasHeading && direction.test(inline)));
    if (segment || isList) {
      if (intro && !numbered) { rows.pop(); listIntro = true; }
      numbered = true; hasHeading = true; orderedList = Boolean(list);
      const order = Number(segment?.[1] || segment?.[2] || list?.[1]);
      const title = inline.replace(/^(?:原?文案\s*[:：]\s*)?【(.*)】$/u, '$1').trim();
      start(order, video ? '' : title);
      field = 'metadata';
      if (!video) {
        if (row) {
          const copy = /^(?:原?文案|【)/u.test(inline);
          row.prose = !copy && inline && (segment || listIntro || standaloneList || direction.test(inline))
            ? [inline + '\n'] : [];
        }
        continue;
      }
    }
    if (imageLabel.test(label)) { field = 'image'; sawImage = true; continue; }
    if (video) {
      if (video[1]) numbered = true;
      if (!hasHeading) start(video[1] ? Number(video[1]) : rows.length + 1, '');
      if (!row || row.labeled || (video[1] && Number(video[1]) !== row.order) || field === 'done') broken = true;
      if (row) {
        if (row.body.join('').trim()) broken = true;
        row.labeled = true;
        if (video[2]) row.body.push(video[2] + '\n');
      }
      field = 'video';
    } else if (/^(?:---+|说明[:：]|备注[:：]|提示[:：]|导演注释[:：])/u.test(label)) {
      field = 'done';
    } else if (row && field === 'video') row.body.push(line);
    else if (row?.prose && field === 'metadata' && trimmed && !/^(?:原?文案|旁白|解说|标题|画幅|比例|时长)\s*[:：]/u.test(label)) row.prose.push(line);
  }
  if (!rows.length || (!numbered && sawImage)) return undefined;
  // Preserve the standard reader's byte-accurate fence selection when there
  // are no explicit row numbers. A trailing empty prompt is still a failure.
  if (!numbered && blockIndex >= 0) {
    return rows.some(item => !item.body.join('').trim()) ? null : undefined;
  }
  if (!sawImage && !rows.some(item => item.labeled || item.block !== undefined)) {
    for (const item of rows) {
      const prose = item.prose?.join('').trim() || '';
      if (!prose || invitation.test(prose)) return null;
      item.body = [prose];
    }
  }
  if (fence || broken || rows.some(item => !item.body.join('').trim())) return null;
  const candidates = rows.map(item => ({block:item.block, order:item.order, title:item.title, prompt:item.body.join('').trim()}));
  let selected = candidates;
  if (selectedBlock !== undefined) {
    if (!Number.isInteger(selectedBlock) || selectedBlock < 0 || selectedBlock > blockIndex) return null;
    selected = candidates.filter(item => item.block !== undefined && (expectedText === undefined
      ? item.block === selectedBlock : item.prompt.replace(/\r\n?/gu,'\n') === expectedText.replace(/\r\n?/gu,'\n').trim()));
    if (selected.length !== 1) return null;
  }
  return {version: 1, createdAt: Date.now(), mode: selected.length === 1 ? 'single' : 'batch',
    items: selected.map(({order, title, prompt}) => ({order, title: title || '分段 ' + order, prompt, label: '任务' + order, source: 'chat-message'}))};
}
