import type { CSSProperties } from "react";

export const DEFAULT_VIDEO_PAGE_APPEARANCE = {
  title: "AI 视频创作台",
  description: "单图 / 首尾帧视频生成 · 批量任务 · 高清输出",
  titleColor: "",
  titleSize: 22,
  descColor: "",
  descSize: 12,
  titleOffsetY: 0,
  descOffsetY: 0,
};

export type VideoPageAppearance = typeof DEFAULT_VIDEO_PAGE_APPEARANCE;

const titleLengths = { title: 48, description: 120 } as const;
// Apply the same compact limits to saved settings, the public header and admin controls.
export const VIDEO_PAGE_HEADING_RANGES = {
  titleSize: [19, 24],
  descSize: [11, 13],
  titleOffsetY: [-3, 3],
  descOffsetY: [-3, 3],
} as const;
const storedHeadingRanges = { titleSize: [19, 56], descSize: [11, 22], titleOffsetY: [-40, 40], descOffsetY: [-40, 40] } as const;

export function readVideoPageAppearance(value: unknown, strict = false): VideoPageAppearance {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    if (strict) throw new Error("无效的页面配置");
    return { ...DEFAULT_VIDEO_PAGE_APPEARANCE };
  }
  const fields = value as Record<string, unknown>;
  const result = { ...DEFAULT_VIDEO_PAGE_APPEARANCE };
  for (const key of ["title", "description"] as const) {
    const text = typeof fields[key] === "string" ? fields[key].trim() : null;
    if (text !== null && text.length <= titleLengths[key] && (key !== "title" || text)) result[key] = text;
    else if (strict) throw new Error(key === "title" ? "标题应为 1 至 48 个字符" : "副标题最多 120 个字符");
  }
  for (const key of ["titleColor", "descColor"] as const) {
    const color = fields[key];
    if (typeof color === "string" && (color === "" || /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color))) result[key] = color;
    else if (strict) throw new Error("颜色请填写十六进制色值，留空跟随主题");
  }
  for (const key of ["titleSize", "descSize", "titleOffsetY", "descOffsetY"] as const) {
    const number = fields[key];
    const [storedMin, storedMax] = storedHeadingRanges[key];
    const [min, max] = VIDEO_PAGE_HEADING_RANGES[key];
    if (typeof number === "number" && Number.isInteger(number) && number >= storedMin && number <= storedMax) {
      result[key] = Math.max(min, Math.min(max, number));
    }
    else if (strict) throw new Error("字号或位置超出了允许范围");
  }
  return result;
}

export function videoPageHeadingStyles(config: VideoPageAppearance) {
  const hasSubtitle = Boolean(config.description);
  const subtitleOffset = hasSubtitle ? config.descOffsetY : config.titleOffsetY;
  return {
    heading: {
      paddingBlockStart: Math.max(0, -config.titleOffsetY),
      paddingBlockEnd: Math.max(0, subtitleOffset),
      maxWidth: "100%",
      minWidth: 0,
    },
    title: {
      color: config.titleColor || undefined,
      fontSize: config.titleSize,
      fontWeight: 620,
      lineHeight: 1.14,
      transform: "translateY(" + config.titleOffsetY + "px)",
      marginBlockEnd: hasSubtitle ? Math.max(0, config.titleOffsetY - subtitleOffset) : undefined,
    },
    subtitle: {
      color: config.descColor || undefined,
      fontSize: config.descSize,
      lineHeight: 1.25,
      transform: "translateY(" + subtitleOffset + "px)",
    },
  } satisfies Record<string, CSSProperties>;
}
