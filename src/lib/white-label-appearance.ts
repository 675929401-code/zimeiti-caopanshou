export const WHITE_LABEL_FONTS = {
  system: { label: "现代黑体", stack: 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif' },
  editorial: { label: "人文宋体", stack: '"Noto Serif CJK SC", "Songti SC", SimSun, serif' },
  rounded: { label: "圆润黑体", stack: '"PingFang SC", "Microsoft YaHei", "Heiti SC", sans-serif' },
} as const;

export const WHITE_LABEL_LAYOUTS = {
  spacious: "品牌封面",
  compact: "简洁名片",
} as const;

export type WhiteLabelAppearance = {
  companyName: string;
  publicName: string;
  welcomeMessage: string;
  primary: string;
  accent: string;
  font: keyof typeof WHITE_LABEL_FONTS;
  layout: keyof typeof WHITE_LABEL_LAYOUTS;
};

export type WhiteLabelAccessCheck = {
  hostname: string;
  publishedReleaseId: string;
  checkedAt: string;
  ownership: "pending" | "passed" | "failed";
  routing: "pending" | "passed" | "failed";
  https: "pending" | "passed" | "failed";
  certificateExpiresAt: string | null;
  code: string;
};

export const DEFAULT_WHITE_LABEL_APPEARANCE: WhiteLabelAppearance = {
  companyName: "",
  publicName: "",
  welcomeMessage: "",
  primary: "#165B51",
  accent: "#B98053",
  font: "system",
  layout: "spacious",
};

export function parseWhiteLabelAppearance(input: unknown): WhiteLabelAppearance {
  if (input == null) return { ...DEFAULT_WHITE_LABEL_APPEARANCE };
  if (typeof input !== "object" || Array.isArray(input)) throw new Error("站点外观格式无效");
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some((key) => !Object.hasOwn(DEFAULT_WHITE_LABEL_APPEARANCE, key))) throw new Error("站点外观含不支持的设置");
  const content = (key: "companyName" | "publicName" | "welcomeMessage", max: number) => {
    const item = value[key] ?? "";
    if (typeof item !== "string" || item.length > max || /[\u0000-\u001f\u007f]/u.test(item)) throw new Error("请检查公司名称、公开署名和首页导语的长度与格式");
    return item.trim();
  };
  const color = (key: "primary" | "accent") => {
    const item = value[key] ?? DEFAULT_WHITE_LABEL_APPEARANCE[key];
    if (typeof item !== "string" || !/^#[0-9a-f]{6}$/iu.test(item)) throw new Error("品牌色须为六位十六进制颜色");
    return item.toUpperCase();
  };
  const font = value.font ?? DEFAULT_WHITE_LABEL_APPEARANCE.font;
  const layout = value.layout ?? DEFAULT_WHITE_LABEL_APPEARANCE.layout;
  if (typeof font !== "string" || !Object.hasOwn(WHITE_LABEL_FONTS, font) ||
      typeof layout !== "string" || !Object.hasOwn(WHITE_LABEL_LAYOUTS, layout)) throw new Error("请选择预设字体和页面版式");
  return {
    companyName: content("companyName", 120),
    publicName: content("publicName", 80),
    welcomeMessage: content("welcomeMessage", 180),
    primary: color("primary"),
    accent: color("accent"),
    font: font as WhiteLabelAppearance["font"],
    layout: layout as WhiteLabelAppearance["layout"],
  };
}

export function whiteLabelButtonInk(color: string): "#FFFFFF" | "#000000" {
  const components = [1, 3, 5].map((offset) => {
    const s = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * components[0] + 0.7152 * components[1] + 0.0722 * components[2];
  return luminance > 0.179 ? "#000000" : "#FFFFFF";
}

export function canServeWhiteLabelPublicRoute(pathname: string, method: string) {
  return (method === "GET" || method === "HEAD") && (
    pathname === "/" || pathname === "/api/branding" ||
    /^\/api\/branding\/assets\/[0-9a-f-]{36}$/iu.test(pathname)
  );
}
