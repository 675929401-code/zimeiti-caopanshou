import type { WorkspaceModelSurface } from "@/lib/workspace-model-policy";

export type WorkspaceProjectId =
  | "image"
  | "cover"
  | "storyboard"
  | "free-canvas"
  | "video"
  | "film"
  | "publish-center"
  | "marketplace-navigation"
  | "digital-human"
  | "voice"
  | "commerce"
  | "manju"
  | "tools"
  | "presets"
  | "cover-templates";

export type WorkspaceEmbeddedTab = "storyboard-presets" | "cover-styles";

export type WorkspaceSpecializedTarget =
  | "digital-human"
  | "voice-studio"
  | "commerce"
  | "manju-workbench"
  | "plugins";

export type WorkspaceProjectGroup = "内容生产" | "专项能力" | "配置与模板";

export interface WorkspaceProjectNavigationEntry {
  id: WorkspaceProjectId;
  label: string;
  description: string;
  group: WorkspaceProjectGroup;
  memberHref?: string;
  surfaceIds?: WorkspaceModelSurface[];
  specializedTarget?: WorkspaceSpecializedTarget;
  embeddedTab?: WorkspaceEmbeddedTab;
}

/** Single source for the workspace project tree: sidebar and content page both read this. */
export const WORKSPACE_PROJECT_GROUPS: readonly WorkspaceProjectGroup[] = ["内容生产", "专项能力", "配置与模板"];

export const WORKSPACE_PROJECT_NAVIGATION: readonly WorkspaceProjectNavigationEntry[] = [
  { id: "cover", label: "封面制作", description: "画面与标题", group: "内容生产", surfaceIds: ["cover-studio"] },
  { id: "storyboard", label: "AI 分镜工作台", description: "分镜图与图生视频", group: "内容生产", surfaceIds: ["storyboard-image", "storyboard-video"] },
  { id: "free-canvas", label: "自由画布", description: "独立画布的图片和视频节点模型", group: "内容生产", surfaceIds: ["free-canvas-image", "free-canvas-video"] },
  { id: "video", label: "AI 视频创作", description: "主站视频制作", group: "内容生产", surfaceIds: ["video-page"] },
  { id: "film", label: "影视工坊", description: "关键帧与镜头视频", group: "内容生产", surfaceIds: ["film-studio-image", "film-studio-video"] },
  { id: "publish-center", label: "发布中心", description: "会员发布平台、排序与开放渠道", group: "内容生产", memberHref: "/publish-center?tab=accounts", surfaceIds: ["publish-center-image", "publish-center-video"] },
  { id: "commerce", label: "带货 Agent", description: "带货创作页面与配置", group: "专项能力", memberHref: "/commerce", surfaceIds: ["commerce-generation-video", "commerce-video"] },
  { id: "voice", label: "智音工坊", description: "会员音色目录与可用状态", group: "专项能力", memberHref: "/voice-studio/workspace", specializedTarget: "voice-studio" },
  { id: "manju", label: "漫剧工作台", description: "漫剧生产能力", group: "专项能力", memberHref: "/youcai", specializedTarget: "manju-workbench" },
  { id: "tools", label: "内容工具箱", description: "管理工作台使用的插件", group: "专项能力", memberHref: "/tools", specializedTarget: "plugins" },
  { id: "marketplace-navigation", label: "左侧菜单排序", description: "调整主站左侧应用菜单的名称、显示和顺序", group: "配置与模板", memberHref: "/" },
  { id: "presets", label: "分镜角色预设", description: "角色图审核与发布", group: "配置与模板", memberHref: "/storyboard-workbench", embeddedTab: "storyboard-presets" },
  { id: "cover-templates", label: "封面模板管理", description: "拆解规则与封面提示词", group: "配置与模板", memberHref: "/cover", embeddedTab: "cover-styles" },
];
