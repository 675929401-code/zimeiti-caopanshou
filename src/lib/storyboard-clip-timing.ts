import { coerceVideoTargetDuration, getVideoTargetDurationOptions, type VideoModelCapabilitySource } from "./video-model-capabilities";

type Frame = {
  videoPrompt: string;
  directorExecution?: { targetDurationSeconds: number; sourceVideoPrompt: string };
  videoSameRequestKeyRequired?: boolean;
  videoTaskDuration?: number;
};
type Timing = { videoDuration: number; videoDurationMode?: "auto" | "manual"; videoModelId: string; videoContract?: { modelId: string; duration: number } };

function seconds(value: string) {
  if (!value.includes(":")) return Number(value);
  const [minutes, rest] = value.split(":").map(Number);
  return rest < 60 ? minutes * 60 + rest : NaN;
}

// Only explicit clip totals and complete, zero-based cue sheets are instructions.
// A pause, a spoken number or a shot length inside the narration is not a clip total.
export function storyboardPromptSeconds(prompt: string): number | undefined {
  const text = prompt.normalize("NFKC").replace(/[﹣−–—~～至到]/gu, "-");
  const totals = new Set<number>();
  for (const match of text.matchAll(/(?:^|[\s,，;；、。|【[(])(?:视频总时长|总时长|视频时长|片长|全片时长|时长|(?:total\s+)?duration)\s*[:=]?\s*(\d{1,3}(?:\.\d+)?)\s*(?:秒|s(?:ec(?:ond)?s?)?\b)/giu)) {
    totals.add(Number(match[1]));
  }
  const heading = text.match(/^\s*(?:【|\[)?(\d{1,3})\s*秒(?:版|视频|短片|动画|镜头脚本|[，,。:】\]\s]|$)/u);
  if (heading) totals.add(Number(heading[1]));
  if (totals.size > 1) return;
  const [explicit] = totals;
  if (explicit !== undefined) return Number.isFinite(explicit) && explicit > 0 ? explicit : undefined;
  const range = /(?<![\d.:])(\d{1,3}(?::\d{2})?(?:\.\d+)?)\s*(秒|s)?\s*[-→]\s*(\d{1,3}(?::\d{2})?(?:\.\d+)?)\s*(秒|s\b)?(?![\d.])/giu;
  let end = 0, shotStart = 0;
  for (const m of text.matchAll(range)) {
    if (!m[2] && !m[4] && !(m[1].includes(":") && m[3].includes(":"))) continue;
    const start = seconds(m[1]), next = seconds(m[3]);
    if (!(next > start)) return;
    // A smaller interval within the current shot can specify a gesture or a cut.
    if (start >= shotStart && next <= end && (start > shotStart || next < end)) continue;
    if (start !== end) return;
    shotStart = start;
    end = next;
  }
  return Number.isFinite(end) && end > 0 ? end : undefined;
}

export function storyboardClipTiming(run: Timing, card: Frame, model?: VideoModelCapabilitySource) {
  const fallback = model ? coerceVideoTargetDuration(model, run.videoDuration) : run.videoDuration;
  const preset = run.videoContract?.modelId === run.videoModelId ? run.videoContract : undefined;
  const original = card.videoSameRequestKeyRequired && card.videoTaskDuration;
  if (original || preset || run.videoDurationMode !== "auto") {
    return { duration: original || preset?.duration || fallback, matched: false, mismatch: undefined };
  }
  const directed = card.directorExecution;
  const requested = directed && directed.sourceVideoPrompt === card.videoPrompt
    ? directed.targetDurationSeconds : storyboardPromptSeconds(card.videoPrompt);
  if (!requested) return { duration: fallback, matched: false, mismatch: undefined };
  if (model && !getVideoTargetDurationOptions(model).includes(requested)) {
    return { duration: fallback, matched: false, mismatch: requested };
  }
  return { duration: requested, matched: true, mismatch: undefined };
}
