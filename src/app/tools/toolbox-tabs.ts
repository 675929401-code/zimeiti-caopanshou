import { AlignLeft, Clapperboard, ScanText, Scissors } from "lucide-react";

export const TOOL_TABS = [
  { id: "text", label: "文案提取", detail: "从链接提取口播", title: "从视频里提取文案", caption: "粘贴分享内容，提取口播原文，也可以同时校正错字和标点。", action: "输入分享链接", Icon: ScanText },
  { id: "video", label: "视频提取", detail: "解析和下载视频", title: "提取原视频", caption: "粘贴平台分享链接，集中查看并下载解析成功的视频。", action: "输入视频链接", Icon: Clapperboard },
  { id: "format", label: "文字排版", detail: "清理空格和段落", title: "让文案更好读", caption: "清理多余空格和空行，把原稿整理成可直接复制的段落。", action: "输入原始文案", Icon: AlignLeft },
  { id: "segment", label: "智能分段", detail: "按口播时长拆分", title: "按口播时长分段", caption: "给长文选择每段的口播时长，查看拆分结果和各段字数。", action: "输入待分段文案", Icon: Scissors },
] as const;
