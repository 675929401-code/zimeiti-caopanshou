import type { PublishingPlatformMetadata } from "./publishing-generic-contract";
import type { PublishingPlatform } from "./publishing-contract";
import { publishingPluginTitleLimit } from "./publishing-native";

type Mode = "text" | "image" | "video";
export const publishingContentModeLabels = { text: "文字", image: "图文", video: "视频" } as const;

const sceneNotes: Record<string, string> = {
  xhs: "按作品内容填写声明。视频需要封面，插件发布后可在小红书核对作品。",
  wxSph: "本站插件通道使用视频与封面。原创、位置与扩展链接按账号实际能力填写。",
  douyin: "浏览器账号走插件通道。官方授权账号收到接力入口后，还需在抖音客户端确认。",
  KWAI: "视频需要封面。具体时长、格式与账号发布条件以接入目录为准。",
  bilibili: "投稿分区、是否转载及相关来源要求，按当前投稿选项填写。",
  wxGzh: "内容送到公众号草稿箱，审核与群发由你在微信公众平台完成。",
  tiktok: "可见范围、评论、合拍及内容声明按账号当前可用选项填写。",
  youtube: "核对可见范围、儿童内容声明及频道对应的发布选项。",
  twitter: "正文长度、回复与引用规则按当前 X 接入目录校验。",
  facebook: "当前接入按已发布作品处理。限定受众的设置需要到 Facebook 操作。",
  instagram: "根据目录选择帖子、Reels 或限时动态。商品标签、用户标记与协作者可在平台补充。",
  threads: "核对回复控制、链接附件与引用条件，以账号当前选项为准。",
  pinterest: "选择账号下可用的画板。视频需要封面。",
  linkedin: "当前通道支持公开并进入主要动态，账号专用正文优先。",
};

export function publishingSceneNote(platform: string) {
  return sceneNotes[platform] ?? "";
}

export function publishingUsesPlatformDraft(platform: string, kind: string) {
  return platform === "wxGzh" && kind === "generic";
}

export function readPublishingScene(platform: string, kind: string, metadata?: PublishingPlatformMetadata) {
  const browser = kind === "browser" && (platform === "xhs" || platform === "wxSph" || platform === "douyin");
  const handoff = kind === "official" && platform === "douyin";
  const limits = metadata?.contentLimits;
  const upstreamModes = Array.isArray(limits?.modes) ? limits.modes : [];
  const modes: Mode[] = browser ? platform === "wxSph" ? ["video"] : ["image", "video"] :
    handoff ? ["image", "video"] : (["text", "image", "video"] as const).filter(mode => upstreamModes.includes({ text: "article2", image: "article", video: "video" }[mode]));
  const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
  const maxTitle = browser || handoff ? publishingPluginTitleLimit(platform as PublishingPlatform) : number(limits?.maxTitleLength);
  const maxBody = browser || handoff ? 1000 : number(limits?.maxBodyLength);
  const maxImages = browser ? platform === "wxSph" ? 0 : platform === "douyin" ? 35 : 9 : handoff ? 12 : number(limits?.maxImages);
  return {
    modes, maxTitle, maxBody, maxImages,
    editor: browser || handoff ? "text" : metadata?.editor,
    topicsSupported: browser || handoff || metadata?.topic?.supported !== false,
    videoCoverRequired: browser ? platform !== "douyin" : kind === "generic" && ["KWAI", "pinterest"].includes(platform),
    delivery: publishingUsesPlatformDraft(platform, kind) ? "平台草稿箱" : handoff ? "手机接力" : browser ? "浏览器插件" : "官方授权",
    note: publishingSceneNote(platform),
  };
}
