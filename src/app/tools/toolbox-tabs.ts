import { FileText, Scissors, Text, Video } from "lucide-react";

export const TOOL_TABS = [
  { id: "text", label: "文案提取", Icon: FileText },
  { id: "video", label: "视频提取", Icon: Video },
  { id: "format", label: "文字排版", Icon: Text },
  { id: "segment", label: "智能分段", Icon: Scissors },
] as const;
