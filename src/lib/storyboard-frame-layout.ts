// A print view of a completed 2×2 board. Never change the prompt, original
// asset, archive, billing record or image used as input to a later generation.
export function frameCaptions(source: string | undefined): string[] | null {
  if (!source || !/2\s*[x×]\s*2/iu.test(source) || !/16\s*[:：]\s*9/u.test(source)) return null;
  const matches = Array.from(source.matchAll(/^英文栏实印文字\s*[:：]\s*[“"]((?:Frame)\s+(\d+)\s*:\s*[^”"\r\n]+)[”"]\s*$/gimu));
  if (matches.length !== 4 || matches.some((m, i) => Number(m[2]) !== i + 1 || m[1].length > 320)) return null;
  return matches.map(m => m[1].trim());
}

export function fitFrameCaptions(lines: string[], width: number, measure: (line: string, px: number) => number) {
  if (lines.length !== 4) return null;
  const widthLimit = width * 0.47;
  for (const rows of [1, 2]) {
    for (const base of [24, 23, 22]) {
      const px = Math.round(width * base / 2560);
      const result = lines.map(line => {
        if (measure(line, px) <= widthLimit) return [line];
        if (rows === 1) return [];
        let best: string[] = [], bestScore = Infinity;
        for (const space of line.matchAll(/\s+/gu)) {
          const index = space.index!;
          const a = line.slice(0, index), b = line.slice(index).trimStart();
          if (a.split(/\s+/u).length < 4 || !b) continue;
          const w1 = measure(a, px), w2 = measure(b, px);
          if (Math.max(w1, w2) > widthLimit) continue;
          const phrase = /[,.:!?]$/u.test(a) || /^(?:as|while|and|but|when|before|after|with)\b/iu.test(b);
          const score = Math.abs(w1 - w2) - (phrase ? widthLimit * 0.25 : 0);
          if (score < bestScore) { bestScore = score; best = [a, b]; }
        }
        return best;
      });
      if (result.every(parts => parts.length > 0)) return { px, rows, result };
    }
  }
  return null;
}

// Find actual white caption bands, not assumed rectangles over the artwork.
// A pale, low-detail room or a board with no white rails must remain untouched.
export function locateFrameBands(data: Uint8ClampedArray, width: number, height: number) {
  const ratios: number[] = [];
  for (let y = 0; y < height; y++) {
    let whites = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (Math.min(data[i], data[i + 1], data[i + 2]) >= 225 && data[i + 3] > 240) whites++;
    }
    ratios.push(whites / width);
  }
  const find = (start: number, end: number) => {
    // Bold letters can occupy most of a scan line for many consecutive
    // pixels. Pair the white margins above and below the type instead of
    // treating the ink as a break between separate panels.
    const edge = Math.max(2, Math.floor(height * 0.003));
    const bands: Array<[number, number]> = [];
    for (let y = Math.floor(height * start); y < Math.floor(height * end); y++) {
      if (ratios[y] < 0.86) continue;
      const prev = bands.at(-1);
      if (prev && prev[1] + 1 === y) prev[1] = y;
      else bands.push([y, y]);
    }
    const margins = bands.filter(([a, b]) => b - a + 1 >= edge);
    if (!margins.length) return null;
    const first = margins[0][0], last = margins[margins.length - 1][1];
    // Some originals include a blank ruled footer after the second caption.
    // Accept only a nearly empty tail, never a third row of artwork.
    const tall = last - first > height * 0.095;
    if (tall && (end !== 1 || last - first > height * 0.16
      || ratios.slice(first + Math.ceil(height * 0.08), last + 1).filter(v => v < 0.9).length > height * 0.012)) return null;
    if (last - first < height * 0.021
      || ratios[first - 3] > 0.5 || !ratios.slice(first, last + 1).some(value => value >= 0.9)) return null;
    const gaps = margins.slice(1).map(([a], i) => a - margins[i][1] - 1);
    if (gaps.some(gap => gap > height * 0.053)) return null;
    return [first / height, (last + 1) / height];
  };
  const mid = find(0.375, 0.55), bottom = find(0.84, 1);
  if (!mid || !bottom || Math.abs(mid[1] - 0.5) > 0.056 || bottom[1] < 0.977
    || Math.abs(bottom[0] - mid[1] - mid[0]) > 0.045) return null;

  // Locate the actual vertical seam. Only accept contiguous neutral lines
  // near the centre that cross the artwork of both rows.
  let left = width, right = -1;
  for (let x = Math.floor(width * 0.473); x < width * 0.527; x++) {
    let count = 0, total = 0;
    for (let y = 3; y < bottom[0] * height - 2; y++) {
      if (y >= mid[0] * height - 2 && y <= mid[1] * height + 2) continue;
      const i = (y * width + x) * 4;
      if (Math.max(data[i], data[i + 1], data[i + 2]) < 80 || Math.min(data[i], data[i + 1], data[i + 2]) > 211) count++;
      total++;
    }
    if (count > total * 0.92) { left = Math.min(left, x); right = x; }
  }
  if (left > right || right - left > width * 0.018) return null;
  // Outer white paper and its fine rule may be wider than the inner seam.
  // Only trim continuous margins; a light wall is not a licence to crop.
  function paperEdge(length: number, line: number, index: (step: number, p: number) => number) {
    for (let step = 0; step < length * 0.025; step++) {
      let white = 0, black = 0;
      for (let p = 0; p < line; p++) {
        const i = index(step, p) * 4;
        if (Math.min(data[i], data[i + 1], data[i + 2]) > 225) white++;
        if (Math.max(data[i], data[i + 1], data[i + 2]) < 50) black++;
      }
      if (white < line * 0.94 && black < line * 0.94) return step / length;
    }
    return 0;
  }
  const topPad = paperEdge(height, width, (y, x) => y * width + x);
  const leftPad = paperEdge(width, height, (x, y) => y * width + x);
  const rightPad = paperEdge(width, height, (x, y) => y * width + width - x - 1);
  return { mid, bottom, left: left / width, right: (right + 1) / width, topPad, leftPad, rightPad };
}

export async function renderFramePrint(image: HTMLImageElement | ImageBitmap, captions: string[]): Promise<Blob | null> {
  const w = "naturalWidth" in image ? image.naturalWidth : image.width;
  const h = "naturalHeight" in image ? image.naturalHeight : image.height;
  if (w < 960 || w * h > 18_000_000 || Math.abs(w / h - 16 / 9) > 0.035) return null;
  const probe = document.createElement("canvas");
  probe.width = Math.min(w, 1536);
  probe.height = Math.round(probe.width * h / w);
  const probeContext = probe.getContext("2d", { willReadFrequently: true });
  if (!probeContext) return null;
  probeContext.drawImage(image, 0, 0, probe.width, probe.height);
  const grid = locateFrameBands(probeContext.getImageData(0, 0, probe.width, probe.height).data, probe.width, probe.height);
  if (!grid) return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const font = (px: number) => '300 ' + px + 'px "Segoe UI Light", "Segoe UI", Arial, sans-serif';
  const fit = fitFrameCaptions(captions, w, (text, size) => {
    ctx.font = font(size);
    return ctx.measureText(text).width;
  });
  if (!fit) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.font = font(fit.px);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillStyle = "#1d232b";
  ctx.imageSmoothingQuality = "high";
  const gap = Math.max(2, Math.round(w / 640));
  const margin = Math.max(2, Math.round(w / 430));
  const half = Math.floor(w / 2), rowHeight = Math.floor(h / 2);
  const strip = Math.round(rowHeight * (fit.rows === 1 ? 0.09 : 0.11));
  for (const [index, text] of fit.result.entries()) {
    const right = index % 2 === 1, lower = index >= 2;
    const sx = Math.ceil(w * (right ? grid.right : grid.leftPad)) + margin;
    const sy = Math.ceil(h * (lower ? grid.mid[1] : grid.topPad)) + margin;
    const sw = Math.floor(w * (right ? 1 - grid.rightPad : grid.left)) - margin - sx;
    const sh = Math.floor(h * (lower ? grid.bottom[0] : grid.mid[0])) - margin - sy;
    const x = right ? half + Math.ceil(gap / 2) : 0, y = lower ? rowHeight : 0;
    const panelWidth = (right ? w : half - Math.floor(gap / 2)) - x;
    const panelHeight = rowHeight - strip;
    // Preserve the aspect ratio. Do not cover the original scene with a label.
    const scale = Math.min(panelWidth / sw, panelHeight / sh);
    const dw = Math.round(sw * scale), dh = Math.round(sh * scale);
    ctx.drawImage(image, sx, sy, sw, sh, right ? x : x + panelWidth - dw, y, dw, dh);
    text.forEach((line, lineIndex) => ctx.fillText(line, x + panelWidth / 2,
      y + panelHeight + strip / 2 + (lineIndex - (text.length - 1) / 2) * fit.px * 1.17));
  }
  return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
}
