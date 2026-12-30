/** One compiler for the editor, the downloaded draft and the rendered master.
 * Input order is editing order. Blank text still reserves its time in the film.
 */
export const TIMELINE_CLIP_LIMIT = 240;
export const CAPTION_TEXT_LIMIT = 12_000;
export const TIMELINE_FPS = 30;
export const MIN_CLIP_SECONDS = 0.1;
export const MAX_CLIP_SECONDS = 3_600;

export interface CaptionInput {
  narration: string;
  durationSeconds: number;
  /** Missing follows the shot. An explicit empty string represents silence. */
  captionText?: string;
}

export interface CaptionCue {
  startMs: number;
  endMs: number;
  text: string;
}

export interface CaptionRow {
  startMs: number;
  endMs: number;
  cues: CaptionCue[];
  readingSpeed: number;
  tooFast: boolean;
  tooShort: boolean;
  unrenderable: boolean;
}

export function formatCaptionTime(ms: number, separator = "."): string {
  const padded = (value: number) => String(Math.floor(value)).padStart(2, "0");
  const hours = padded(ms / 3_600_000);
  const minutes = padded((ms / 60_000) % 60);
  const seconds = padded((ms / 1_000) % 60);
  return hours + ":" + minutes + ":" + seconds + separator + String(ms % 1_000).padStart(3, "0");
}

export function isUsableClipRange(start: number, end: number) {
  return Number.isFinite(start) && Number.isFinite(end) && start >= 0
    && end <= MAX_CLIP_SECONDS && end - start >= MIN_CLIP_SECONDS - 1e-9;
}

export function timelineDurationMs(inputs: readonly Pick<CaptionInput, "durationSeconds">[]) {
  return Math.round(inputs.reduce((sum, item) => sum + item.durationSeconds, 0) * 1_000);
}

export function normalizeCaptionText(input: string) {
  // SRT blank lines delimit events. Do not interpret user text as markup or ASS instructions.
  return input.toWellFormed()
    .replace(/\r\n?|\u2028|\u2029/g, "\n")
    .replace(/[\p{Cc}\uFEFF\u202a-\u202e\u2066-\u2069]/gu, (c) => c === "\n" || c === "\t" ? c : "")
    .replace(/-->/g, "→")
    .replace(/<(?=[/!?a-z])/gi, "＜")
    .replace(/\{(?=\\)/g, "｛")
    .replace(/\\(?=[Nnh])/g, "＼")
    .split("\n").map((line) => line.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
}

const segmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });
const stops = /[。？！；，、：,.?!;:\s…]$/u;
const closing = /^[，。！？：；、,.!?;:）】》」』”’…]/u;
const opening = /[（【《「『“‘]$/u;
const word = /^[A-Za-z0-9]$/u;
const numeral = /^[一二三四五六七八九十百千万几两每这那0-9]$/u;
const classifier = /^[个只艘盏朵匹头本名位张条根座扇架颗枚段束片次封件杯把辆支间天年]$/u;

function units(text: string): number {
  return /^[\u0020-\u007e]$/u.test(text) ? 1 : 2;
}

interface CaptionLine { text: string; units: number }

function wrapLine(source: string, limit: number): CaptionLine[] {
  const glyphs = Array.from(segmenter.segment(source), (part) => part.segment);
  const widths = glyphs.map(units);
  let remaining = widths.reduce((sum, value) => sum + value, 0);
  const lines: CaptionLine[] = [];
  for (let start = 0; start < glyphs.length;) {
    let end = start;
    let width = 0;
    while (end < glyphs.length && width + widths[end] <= limit) width += widths[end++];
    if (end < glyphs.length) {
      // Prefer a pause, then a word boundary. Keep paired punctuation with its text.
      let best = end;
      let score = -Infinity;
      for (let i = end, used = width; i > start && used >= limit * 0.45; i--) {
        const left = glyphs[i - 1];
        const right = glyphs[i];
        // Balance the last two lines and keep a quantity and its noun together.
        // Use the same rules in every runtime, independent of ICU word dictionaries.
        const paired = remaining <= 2 * limit;
        const quantityStarts = numeral.test(right) && classifier.test(glyphs[i + 1] || "");
        const splitsQuantity = (numeral.test(left) && classifier.test(right))
          || (numeral.test(glyphs[i - 2] || "") && classifier.test(left));
        const rating = (paired ? -Math.abs(used - remaining * 0.54) : used)
          + (stops.test(left) ? limit * 0.45 : 0) + (quantityStarts ? 4 : 0)
          - (paired && remaining - used > limit ? 200 : 0)
          - (splitsQuantity ? 40 : 0)
          - (closing.test(right) || opening.test(left) ? 100 : 0)
          - (word.test(left) && word.test(right) ? 50 : 0);
        if (rating > score) { score = rating; best = i; }
        used -= widths[i - 1];
      }
      end = best;
    }
    const text = glyphs.slice(start, end).join("").trim();
    const taken = widths.slice(start, end).reduce((a, b) => a + b, 0);
    remaining -= taken;
    if (text) lines.push({ text, units: taken });
    start = end;
  }
  return lines;
}

export function compileCaptionRow(input: CaptionInput, startMs: number, endMs: number, aspectRatio: string): CaptionRow {
  const text = normalizeCaptionText(input.captionText ?? input.narration);
  const width = aspectRatio === "9:16" ? 10 : aspectRatio === "3:4" ? 12 : 16;
  const lines = text.split("\n").flatMap((line) => line ? wrapLine(line, width * 2) : []);
  const groups: CaptionLine[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    const second = lines[i + 1];
    groups.push({
      text: second ? lines[i].text + "\n" + second.text : lines[i].text,
      units: lines[i].units + (second?.units || 0),
    });
  }
  const duration = endMs - startMs;
  const weight = groups.reduce((sum, item) => sum + item.units, 0);
  let used = 0;
  let cursor = startMs;
  let readingSpeed = 0;
  let tooShort = false;
  let unrenderable = duration <= 0;
  const cues = groups.map((group, index) => {
    used += group.units;
    const next = index + 1 === groups.length ? endMs : startMs + Math.round(duration * used / weight);
    const ms = next - cursor;
    readingSpeed = Math.max(readingSpeed, group.units * 500 / Math.max(1, ms));
    tooShort ||= ms < 834;
    unrenderable ||= ms < Math.ceil(1_000 / TIMELINE_FPS);
    const cue = { startMs: cursor, endMs: next, text: group.text };
    cursor = next;
    return cue;
  });
  return { startMs, endMs, cues, readingSpeed, tooFast: readingSpeed > 9, tooShort, unrenderable };
}

export function compileCaptionTrack(inputs: readonly CaptionInput[], aspectRatio = "16:9") {
  let elapsed = 0;
  const rows = inputs.map((input) => {
    const startMs = Math.round(elapsed * 1_000);
    elapsed += input.durationSeconds;
    return compileCaptionRow(input, startMs, Math.round(elapsed * 1_000), aspectRatio);
  });
  const cues = rows.flatMap((row) => row.cues);
  const blocked = rows.some((row) => row.unrenderable);
  const srt = blocked ? "" : cues.map((cue, i) => [
    String(i + 1),
    formatCaptionTime(cue.startMs, ",") + " --> " + formatCaptionTime(cue.endMs, ","),
    cue.text,
  ].join("\n")).join("\n\n");
  return { rows, cues, srt, blocked, durationMs: Math.round(elapsed * 1_000) };
}
