import { isChatPromptDeliveryMessageReady } from "./chat-prompt-delivery-state";
import { parseStoryboardDirectorIntake } from "./storyboard-director-intake";
import { parseSegmentedScript } from "./storyboard-director-protocol";
import { buildStoryboardPromptDraftDetail } from "./storyboard-prompt-draft";
import { buildPlainPromptDraftDetail, inspectStoryboardReply } from "./storyboard-plain-prompt-draft";
import { parseStoryboardCanvasImport, type StoryboardCanvasImportPlan, type StoryboardCanvasImportSegment } from "./storyboard-canvas-bridge";
import { storyboardVideoPromptViolation } from "./storyboard-single-frame-video-prompt";
import type { StructuredAgentOutputReadyDetail } from "./structured-agent-output";

const PET_DIRECTORS = new Set(["agent-1798500269628-xxg5e1", "agent-1798500294997-jlldzg"]);

export function isPetDirector(id: unknown): id is string {
  return typeof id === "string" && PET_DIRECTORS.has(id);
}

type Source = { id: string; role: string; content: string };
type Reply = Source & { isStreaming?: boolean; streamStatus?: string; error?: string };
type Delivery =
  | { ready: true; plan: StoryboardCanvasImportPlan; detail: StructuredAgentOutputReadyDetail }
  | { ready: false; reason: string; repair?: string };

function clipProblem(text: string, duration: number): string {
  const declared = text.match(/^\s*(?:(?:视频|本段|总)?(?:时长|片长)?\s*[:：]?\s*)(\d+(?:\.\d+)?)\s*(?:秒|s)/iu);
  if (!declared || Number(declared[1]) !== duration) return "请在视频词开头写明本段片长 " + duration + " 秒。";
  if (!/图(?:片)?\s*1(?!\d)/u.test(text) || /图片\s*(?:[2-9]|\d{2,})/u.test(text)) return "请只用本段首帧图片1作为视频起点。";
  const ranges = [...text.matchAll(/[【\[]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*(?:[-–—~～至到])\s*(\d+(?:\.\d+)?)\s*(?:秒|s)\s*[】\]]/giu)];
  if (!ranges.length || ranges.length !== (text.match(/[【\[]\s*\d/gu) || []).length) return "请用【0–2秒】这样的时间区间逐拍标出演出。";
  let end = 0;
  for (const [index, range] of ranges.entries()) {
    const next = Number(range[2]);
    if (Number(range[1]) !== end || next <= end || next > duration) {
      return "第 " + (index + 1) + " 拍应从 " + end + " 秒接续，结束时间不能超过 " + duration + " 秒。";
    }
    const action = text.slice(range.index! + range[0].length, ranges[index + 1]?.index);
    if (!/[\p{L}]/u.test(action)) return "请补写第 " + (index + 1) + " 拍的动作。";
    end = next;
  }
  if (end !== duration) return "视频动作只写到 " + end + " 秒，请接续到 " + duration + " 秒。";
  return storyboardVideoPromptViolation(text) || "";
}

function matchesRatio(text: string, ratio: string) {
  const ratios = [...text.matchAll(/(?<!\d)(\d{1,2})\s*[:：]\s*(\d{1,2})(?!\d)/gu)];
  return ratios.length > 0 && ratios.every(item => item[1] + ":" + item[2] === ratio);
}

// Only the nearest submitted card can authorize import. Never derive missing
// narration, timing, or mode from the answer itself, even for historical chats.
export function reviewPetDirectorReply(message: Reply, messages: readonly Source[] | undefined): Delivery {
  if (!isChatPromptDeliveryMessageReady(message)) return { ready: false, reason: "回复未完整结束，暂不能推送。" };
  const at = messages?.findIndex(item => item.id === message.id) ?? -1;
  const request = at < 1 ? undefined : messages?.slice(0, at).findLast(item => item.role === "user")?.content;
  const intake = request && parseStoryboardDirectorIntake(request);
  if (!intake || intake.missingFields.length) {
    return { ready: false, reason: "找不到本轮完整接收卡。请带上原分段、时长、画幅、风格、视频偏好和角色模式重新提交。" };
  }
  const input = intake.input;
  const originals = parseSegmentedScript(input.segmented_script);
  if (!originals.length || originals.some((s, i) => s.source_index !== i + 1)) {
    return { ready: false, reason: "请在接收卡中从第 1 段起连续编号，补齐空段或重号后重新提交。" };
  }
  const reject = (reason: string): Delivery => ({
    ready: false, reason,
    repair: ["请按以下要求修复上一份分镜，保留合格内容并重新输出完整稿。", reason,
      "逐段照录原文，每段按顺序附独立的生图提示词与图生视频提示词，两者各用一个闭合的 text 代码块。", "", request].join("\n"),
  });
  const shape = inspectStoryboardReply(message.content);
  if (shape.segmentError || shape.modeError) return reject(shape.segmentError || shape.modeError);
  const references = input.visual_asset_mode === "角色参考模式";
  if (references !== shape.hasAssets) return reject(references
    ? "请在第 1 段之前补齐主要角色的三视图提示词，每个角色单独列出。"
    : "普通模式请移除独立三视图，保留每段的两条提示词。");
  const detail = buildStoryboardPromptDraftDetail(message, input) ?? buildPlainPromptDraftDetail(message, input);
  const plan = detail && parseStoryboardCanvasImport(detail, { expectedInput: input });
  const narrationMissing = shape.narrations.findIndex(narration => !narration);
  if (narrationMissing >= 0) return reject("第 " + (narrationMissing + 1) + " 段缺少原文，请逐字照录接收卡文案。");
  if (!detail || !plan || plan.segments.length !== originals.length || shape.narrations.length > originals.length) {
    const mismatch = originals.findIndex((s, i) => shape.narrations[i] && s.narration !== shape.narrations[i]);
    if (mismatch >= 0) return reject("第 " + (mismatch + 1) + " 段文案与接收卡不符，请逐字还原，保留标点。");
    if (shape.narrations.length !== originals.length) return reject("接收卡共 " + originals.length + " 段，回复识别到 " + shape.narrations.length + " 段。请核对编号和原文。");
    const blocks = message.content.split(/^(?:#+\s*)?(?:\*\*)?\d+\s*\\?[.、]\s*【/gmu).slice(1);
    for (const [i, block] of blocks.entries()) {
      if (!/生图提示词/u.test(block)) return reject("第 " + (i + 1) + " 段缺少生图提示词。");
      if (!/视频提示词/u.test(block)) return reject("第 " + (i + 1) + " 段缺少图生视频提示词。");
    }
    return reject("分镜台未能完整读取。请按 1.【原文】连续编号，分别补齐生图、图生视频提示词和独立代码块。");
  }
  if (plan.importWarnings?.length || (plan.executionMode === "reference") !== references) return reject("请按接收卡的角色模式重新整理提示词。");
  const assets = plan.visualAssetPlan?.assets || [];
  if (references && (!assets.length || assets.some(a => !a.referencePrompts[0]?.prompt.trim()) || new Set(assets.map(a => a.name)).size !== assets.length)) {
    return reject("请为每个角色提供独立名称和完整三视图提示词。");
  }
  for (const [i, segment] of plan.segments.entries()) {
    const prefix = "第 " + (i + 1) + " 段";
    if (segment.sourceIndex !== i + 1 || segment.narration !== originals[i].narration) return reject(prefix + "请逐字保留接收卡原文和编号。");
    for (const [kind, text] of [["生图", segment.imagePrompt], ["视频", segment.videoPrompt]]) {
      if (!text.trim() || /^(?:\d+\s*[:：]\s*\d+\s*[，,。]?\s*)?(?:同上|略|待补|待定|省略)[。…]*$/u.test(text.trim())) return reject(prefix + "缺少完整的" + kind + "提示词。");
      if (!matchesRatio(text, input.aspect_ratio)) return reject(prefix + kind + "词请明确使用接收卡画幅 " + input.aspect_ratio + "。");
    }
    const issue = clipProblem(segment.videoPrompt, input.target_duration_seconds);
    if (issue) return reject(prefix + "，" + issue);
  }
  return { ready: true, plan, detail };
}

export function petNarration(segment: StoryboardCanvasImportSegment) {
  return segment.sourceIndex + ".【" + segment.narration + "】";
}

export function petSegmentText(segment: StoryboardCanvasImportSegment) {
  return [petNarration(segment), "生图提示词\n" + segment.imagePrompt, "图生视频提示词\n" + segment.videoPrompt].join("\n\n");
}

export function petDeliveryText(plan: StoryboardCanvasImportPlan) {
  const roles = (plan.visualAssetPlan?.assets || []).map(a =>
    "视觉资产：" + (a.role === "pet" ? "宠物" : "人物") + "·" + a.name.replace(/^(宠物|人物)\s*·\s*/u, "") + "\n三视图生图提示词\n" + a.referencePrompts[0].prompt);
  return [...roles, ...plan.segments.map(petSegmentText)].join("\n\n");
}
