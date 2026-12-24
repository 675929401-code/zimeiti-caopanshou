/** Layout only. Copy and workbench handoff read the unmodified code.textContent. */
type Break = { start: number; end: number; kind: "time" | "shot" | "frame" | "field" | "note" };

const cue = /(?:^|(?<=[。！？；;.!?：:\n]))[ \t]*(?:(\d{1,3}(?:\.\d+)?\s*(?:s|秒)?\s*[-–—~～至]\s*\d{1,3}(?:\.\d+)?\s*(?:秒|s\b))|((?:第\s*)?(?:\d{1,2}|[一二三四五六七八九十])\s*(?:格|镜头|镜|帧)(?=[：:、.，,\s]))|((?:frame|shot)\s*\d{1,2}\s*[:：])|((?:画面|镜头|风格|场景|主体|动作|构图|光线|运镜|音效|约束|负面提示词|角色设定|画面比例|镜头运动|景别|环境|人物|色调|画风|时长|声音|背景)\s*[:：])|(\d{1,2})(?=[\u4e00-\u9fff])|(?=(?:每格底部|每格下方|全程仅|仅环境声|全程保持|禁止出现)))/giu;

function promptBreaks(text: string): Break[] {
  const points: Break[] = [];
  let numbered = 0;
  for (const match of text.matchAll(cue)) {
    const [, time, shot, frame, field, number] = match;
    // "四格：1中景…" introduces the grid. Keep the label with the introduction.
    if (shot && /^([二三四五六七八九十]|\d{1,2})格$/u.test(shot) &&
        /^[：:]\s*1(?=[\u4e00-\u9fff])/u.test(text.slice(match.index + match[0].length))) continue;
    if (number) {
      // Bare numbers are shots only within an explicitly numbered grid.
      if (Number(number) !== numbered + 1 ||
          (!numbered && !/(?:[二三四五六七八九十\d]+格|分镜|故事板)[：:]\s*$/u.test(text.slice(Math.max(0, match.index - 16), match.index)))) continue;
      numbered++;
    }
    const kind = time ? "time" : shot || number ? "shot" : frame ? "frame" : field ? "field" : "note";
    const end = match.index + match[0].length;
    const start = end - (time || shot || frame || field || number || "").length;
    // Existing line breaks already separate the blocks.
    if (points.length < 120) points.push({ start, end, kind });
    else break;
  }
  return points;
}

function compactHeading(wrapper: HTMLElement) {
  const previous = wrapper.previousElementSibling;
  if (!previous?.matches("h1,h2,h3,h4,h5,h6,p")) return;
  const purpose = wrapper.dataset.codePurpose;
  const isLabel = (value: string) => {
    const label = value.trim().replace(/[：:]$/u, "").trim();
    return purpose === "image-prompt" ? /^(?:生图|图片|图像|文生图|image)\s*(?:提示词|prompt)$/iu.test(label)
      : purpose === "video-prompt" && /^(?:视频|图生视频|文生视频|video)\s*(?:提示词|prompt)$/iu.test(label);
  };
  if (previous.querySelector("a,img,code,button")) return;
  if (isLabel(previous.textContent || "")) {
    previous.setAttribute("data-prompt-caption", "");
    return;
  }
  const br = previous.querySelector("br:last-of-type");
  if (!br) return;
  const suffix = [];
  for (let node = br.nextSibling; node; node = node.nextSibling) suffix.push(node);
  if (!isLabel(suffix.map(node => node.textContent).join(""))) return;
  const caption = wrapper.ownerDocument.createElement("span");
  caption.setAttribute("data-prompt-caption", "");
  br.replaceWith(caption);
  caption.append(br, ...suffix);
}

export function preparePromptReading(wrapper: HTMLElement) {
  if (!wrapper.dataset.codePurpose?.endsWith("-prompt")) return;
  compactHeading(wrapper);
  const code = wrapper.querySelector("pre > code");
  if (!code || code.children.length) return;
  const text = code.textContent || "";
  const breaks = promptBreaks(text);
  if (!breaks.some(point => point.kind !== "note")) return;
  const doc = code.ownerDocument;
  const fragment = doc.createDocumentFragment();
  fragment.append(text.slice(0, breaks[0].start));
  breaks.forEach(({ start, end, kind }, index) => {
    const row = doc.createElement("span");
    row.dataset.promptPart = kind;
    if (start !== end) {
      const mark = doc.createElement("span");
      mark.dataset.promptCue = "";
      mark.textContent = text.slice(start, end);
      row.append(mark);
    }
    row.append(text.slice(end, breaks[index + 1]?.start));
    fragment.append(row);
  });
  code.replaceChildren(fragment);
  wrapper.dataset.promptLayout = "sections";
}
