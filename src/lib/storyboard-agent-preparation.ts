import type { StoryboardCanvasImportPlan } from "./storyboard-canvas-bridge";
import { getImageModelCapabilities, type ImageModelIdentity } from "./image-model-capabilities";
import { isStoryboardImageWorkflow } from "./storyboard-video-inputs";
import { resolveStoryboardVideoSelection, storyboardVideoModelSelectionIssue, type StoryboardVideoSelectionModel } from "./storyboard-video-model-selection";

type Ratio = "16:9" | "9:16" | "1:1";
type ImageChoice = ImageModelIdentity & {
  id: string; available: boolean; generationReady: boolean; priceReady: boolean;
  aspectRatios?: readonly string[]; minReferenceImages?: number; requiresImage?: boolean;
};
type VideoChoice = StoryboardVideoSelectionModel & { id: string; supportsPrompt: boolean; displayName?: string; name?: string; variantLabel?: string; directoryWarning?: string };

const voiceLabel = /^(?:原文旁白|旁白文案|(?:后期|画外)?旁白|画外音|后期配音|解说词|VO|voice[- ]?over)(?:[（(](?:后期|后期配音|另配|后期另配)[）)])?\s*[:：]\s*(.+)$/iu;
const postOnly = /^(?:旁白[（(](?:后期|后期配音|另配)[）)]|旁白后期配|(?:旁白|配音|画外音)(?:由)?后期(?:另配|配音|添加|录制|制作|配制|加入|处理)|后期(?:另配|添加|加入|录制)?(?:旁白|配音|画外音)|旁白另配)$/u;
const normalizeLine = (value: string) => value.trim().replace(/^[“「"【](.+)[”」"】]$/u, "$1").trim();

/** Only a positively identified script belongs in the voice track. Some old
 * unbound messages store Markdown headings instead of narration in this field. */
export function prepareStoryboardVoiceover(narration: string, prompt: string, headingsOnly = false) {
  const raw = /^(?:分段|段落)\s*\d+$/u.test(narration.trim()) ? "" : narration.trim();
  const labelled = raw.split(/\r?\n/u).map(line => {
    const text = line.trim().replace(/^[#*> \t]+|[*]+$/gu, "").replace(/\*\*/gu, "")
      .replace(/^(?:段落|分段|第)?\s*\d+\s*段?\s*[.．、:：｜|]\s*/u, "");
    return text.match(voiceLabel)?.[1] || (headingsOnly ? text.match(/^(?:原文案?|文案)\s*[:：]\s*(.+)$/u)?.[1] : undefined);
  }).filter(Boolean);
  let voice = labelled.length === 1 && (headingsOnly || !raw.includes("\n")) ? normalizeLine(labelled[0]!) : headingsOnly ? "" : raw;
  const lines = prompt.split(/\r?\n/u).flatMap(line => {
    const tail = line.match(/^(.+[。；;])\s*([^\s。；;][^。；;]*。?)$/u);
    return tail && voiceLabel.test(tail[2]) ? [tail[1], tail[2]] : [line];
  });
  const marked = lines.map(line => line.trim().match(voiceLabel)?.[1]).filter(Boolean);
  const sole = marked.length === 1 ? normalizeLine(marked[0]!) : "";
  // Never overwrite a conflicting transcript, remove unlabeled actions or
  // convert actual dialogue to a narration. Leave ambiguity visible for repair.
  const take = Boolean(sole && labelled.length <= 1 && (!voice || normalizeLine(voice) === sole));
  const cleanLines = take ? lines.filter(line => !voiceLabel.test(line.trim())) : prompt.split(/\r?\n/u);
  const body = cleanLines
    .map(line => line.split(/([。；;，,、])/u).map((part, i, all) => {
      if (i % 2) {
        if (postOnly.test(all[i - 1].trim())) return "";
        if (postOnly.test(all[i + 1].trim()) && (i + 2 === all.length || (i + 4 === all.length && !all[i + 3].trim()))) return /[，,、]/u.test(part) ? "。" : part;
        return part;
      }
      return postOnly.test(part.trim()) ? "" : part;
    }).join("")).join("\n").trim();
  if (!body) return { narration: voice, videoPrompt: prompt };
  if (take && !voice) voice = sole;
  return { narration: voice, videoPrompt: body === prompt.trim() ? prompt : body };
}

export function matchesStoryboardVideo(model: VideoChoice, ratio: Ratio, duration: number) {
  const target = { ratio, duration };
  if (!model.supportsPrompt || !model.supportsImageInput || !isStoryboardImageWorkflow(model) || storyboardVideoModelSelectionIssue(model, target)) return false;
  const actual = resolveStoryboardVideoSelection(model, target);
  return actual.ratio === ratio && actual.duration === duration;
}

export function preferredStoryboardRatio(preferred: Ratio | undefined, current: Ratio, supported: readonly Ratio[]) {
  if (preferred && supported.includes(preferred)) return preferred;
  return supported.includes(current) ? current : supported[0] || current;
}

// New imports only. Reopening an existing project or polling a submitted task
// must never reprice it, mutate its binding, or send another generator request.
export function matchStoryboardImport<I extends ImageChoice, V extends VideoChoice>(
  plan: StoryboardCanvasImportPlan, current: { imageModelId: string; videoModelId: string },
  images: readonly I[], videos: readonly V[],
) {
  const ratio = plan.settings.aspectRatio;
  const imageRatio = plan.phase === "assets" ? "16:9" : ratio;
  const duration = plan.settings.targetDurationSeconds;
  const assets = plan.visualAssetPlan?.assets || [];
  const useRefs = plan.visualAssetPlan?.mode === "selected" && plan.phase !== "assets" && plan.executionMode !== "ordinary";
  const counts = plan.segments.map(segment => {
    if (!useRefs) return { all: 0, cast: 0 };
    const refs = segment.visualAssetRefs ?? assets.filter(asset => !asset.sceneId || asset.sceneId === segment.sceneId);
    return { all: refs.length, cast: refs.filter(ref => ref.role === "character" || ref.role === "pet").length };
  });
  const maxRefs = Math.max(plan.executionMode === "chained" && plan.segments.length > 1 ? 1 : 0, ...counts.map(c => c.all));
  const maxCast = Math.max(0, ...counts.map(c => c.cast));
  const minRefs = !counts.length || plan.phase === "assets" || assets.some(a => !a.source) ? 0 : Math.min(...counts.map(c => c.all));
  const fitsImage = (model: I) => {
    if (!model.available || !model.generationReady || !model.priceReady || (model.aspectRatios?.length && !model.aspectRatios.includes(imageRatio))) return false;
    if (Math.max(model.minReferenceImages || 0, model.requiresImage ? 1 : 0) > minRefs) return false;
    const caps = getImageModelCapabilities(model);
    return maxRefs === 0 || (caps.supportsReferenceInput && caps.maxReferenceImages >= maxRefs && caps.maxCharacterReferences >= maxCast);
  };
  const image = images.find(m => m.id === current.imageModelId && fitsImage(m)) || images.find(fitsImage);
  const fitsVideo = (model: V) => matchesStoryboardVideo(model, ratio, duration);
  // Only the original, verified intake can constrain a family. Never infer it from the output text.
  const profile = plan.intakeVerified ? plan.originalInput?.video_model_profile?.trim() || "" : "";
  const family = /^Grok\b/i.test(profile) ? /grok/i
    : /^MiniMax\s*H3/i.test(profile) ? /minimax[\s-]*h3/i
    : /^Omni/i.test(profile) ? /omni.*flash|flash.*omni/i : null;
  const compatible = videos.filter(m => !m.directoryWarning && fitsVideo(m)
    && (!family || family.test(m.displayName || m.name || "")));
  const video = compatible.find(m => m.id === current.videoModelId)
    || (family && compatible.find(m => m.variantLabel === "A" && !/preview/i.test(m.displayName || m.name || "")))
    || compatible[0];
  return { image, video, ratio, imageRatio, duration, maxRefs, maxCast };
}
