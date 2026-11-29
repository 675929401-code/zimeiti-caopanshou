export const SHORTCUT_LAYOUT_UPDATE = "shortcut-layout:published";

export type ShortcutLayoutRow = {
  id: string;
  title: string;
  icon_svg: string;
  icon_color: string;
  link_type: string;
  link_value: string;
  sort_order: number;
  is_active: boolean;
};

const defaults = [
  ["漫剧创作", "/youcai", "#8b5cf6", '<path d="m12 3-1.2 3.5a3 3 0 0 1-1.9 1.9L5.4 9.6l3.5 1.2a3 3 0 0 1 1.9 1.9L12 16.2l1.2-3.5a3 3 0 0 1 1.9-1.9l3.5-1.2-3.5-1.2a3 3 0 0 1-1.9-1.9z"/><path d="m18.5 15-.7 2a2 2 0 0 1-1.3 1.3l-2 .7 2 .7a2 2 0 0 1 1.3 1.3l.7 2 .7-2a2 2 0 0 1 1.3-1.3l2-.7-2-.7a2 2 0 0 1-1.3-1.3z"/>'],
  ["效率工具", "/tools", "#22c55e", '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.8 3.8z"/>'],
  ["分镜编排", "/storyboard-workbench", "#f59e0b", '<path d="M4 11h16v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 11 6.5 5H10l-2.5 6M10 11l2.5-6H16l-2.5 6M16 11l2.5-6H20"/><path d="M4 5h16"/>'],
  ["封面设计", "/cover", "#ec4899", '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>'],
  ["发布中心", "/publish-center", "#a855f7", '<path d="m3 11 18-7-7 18-3-8-8-3Z"/><path d="m11 14 10-10"/>'],
  ["带货创作", "/commerce", "#f97316", '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>'],
] as const;

const retiredTargets = new Set(["/formatter", "/segmenter", "/extract", "/tools?tab=text", "/short-drama", "/image-workbench", "/free-canvas", "/digital-human", "/media-history", "/aid", "aid-launch", "/agents", "agents"]);
const retiredTitles = new Set(["格式", "格式去除", "智能分段", "分段工具", "文案提取", "视频提取", "视频文案提取", "网页提取", "影视工坊", "短剧工坊", "AI数字人", "Users AI数字人", "自由画布", "作品历史", "智能体", "AI生图工作台", "3D动画工作流", "3D动画"]);
export function isListedShortcut(item: Pick<ShortcutLayoutRow, "title" | "link_value">) {
  return !retiredTargets.has(item.link_value) && !retiredTitles.has(item.title)
    && !/^(?:AI漫剧|漫剧平台|AID)/iu.test(item.title.replace(/\s+/g, ""));
}
const defaultMatch = (item: ShortcutLayoutRow) => defaults.some(([, target]) => item.link_value.split("?")[0] === target);

export function projectShortcutLayout(rows: ShortcutLayoutRow[]) {
  const current = rows.filter(isListedShortcut);
  const added = defaults.flatMap(([title, target, color, svg], index) =>
    current.some(row => row.link_value.split("?")[0] === target) ? [] : [{
      id: "3833f0eb-b8ba-49a6-a100-" + String(index + 1).padStart(12, "0"),
      title, link_type: "internal", link_value: target, icon_color: color, icon_svg: svg,
      sort_order: 1000 + index, is_active: true,
    }]);
  return [...current, ...added].sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
    .map(item => ({ ...item, builtIn: defaultMatch(item) }));
}

export function announceShortcutLayout() {
  window.dispatchEvent(new Event(SHORTCUT_LAYOUT_UPDATE));
  try { window.localStorage.setItem(SHORTCUT_LAYOUT_UPDATE, crypto.randomUUID()); } catch { /* current tab still updates */ }
}

export function hasValidShortcutDestination(mode: string, link: string) {
  if (mode === "internal") return /^\/(?![\/\\])[^\\\s]*$/u.test(link);
  if (mode === "action") return /^[a-z0-9_-]+$/iu.test(link);
  if (mode !== "external") return false;
  try {
    const url = new URL(link);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}

/** Only fixed SVG drawing elements and attributes may cross into an inline icon. */
export function safeShortcutSvg(input: string): string {
  if (typeof input !== "string" || input.length > 12000) return "";
  const tag = /\s*<\/?(?:path|rect|circle|line|polyline|polygon|ellipse|g)\b(?:\s+(?:d|x|x1|x2|y|y1|y2|cx|cy|rx|ry|r|width|height|points|fill|fillOpacity|fill-opacity|stroke|stroke-width|stroke-linejoin|stroke-linecap|opacity|transform)="[a-z0-9, .#+%()\-]*")*\s*\/?>/giy;
  while (tag.lastIndex < input.trimEnd().length) {
    if (!tag.exec(input)) return "";
  }
  return input.trim();
}
