/**
 * 全站主题统一注册表（单一数据源）
 *
 * 当前在线主题：
 *   soft-white     柔光白（固定浅色主题）
 *   lattice        暮夜紫（固定深色，沿用已保存偏好的 key）
 *
 * 安全机制：
 *   所有入口（用户偏好 DB / localStorage / 管理员设置）必须经过
 *   normalizeTheme() 校验——已下线或未知主题统一回退到默认主题，
 *   防止 CSS 变量缺失导致页面无样式。
 */

/**
 * 平台未发布外观或外观读取暂不可用时的安全兜底。
 * 2026-10-03 起全平台默认发布为柔光白，确保首次访问、部署切换和
 * 数据库短暂不可用时不会回落到另一套主题。
 */
export const DEFAULT_THEME = "soft-white";

export type ThemeMode = "light" | "dark";

/**
 * 两套主题均为完整、固定的明暗视觉。持久化层保留 system/light/dark
 * 兼容值，实际渲染仍由主题自身决定，避免系统外观把柔光白切成深色。
 */
export const THEME_MODE_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemeModePreference = (typeof THEME_MODE_PREFERENCES)[number];

/** 柔光白是默认固定浅色主题；平台未写入设置时也必须保持浅色。 */
export const DEFAULT_MODE_PREFERENCE: ThemeModePreference = "light";

/** 用户个性化外观恰好保留七天；服务端 IP 指纹变化会提前失效。 */
export const USER_APPEARANCE_PREFERENCE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** 数组顺序同时用于用户菜单、后台预览和允许持久化的主题。 */
const THEME_CATALOG = [
  {
    id: "soft-white", label: "柔光白", mode: "light",
    description: "温润柔白底色、玉石强调与克制状态",
    accent: "#17675A", bg: "#F5F3EE", sidebar: "#FFFEFB",
    dot: "#FFFFFF", dotBorder: "#8F8D9B", ring: "rgba(126,125,139,0.35)",
  },
  {
    id: "lattice", label: "暮夜紫", mode: "dark",
    description: "深夜蓝底色、半透紫色面板与柔和焦点",
    accent: "#B6A8FF", bg: "#101120", sidebar: "#191B30",
    dot: "#B6A8FF", dotBorder: "rgba(255,255,255,0.20)", ring: "rgba(182,168,255,0.24)",
  },
] as const;

export const LIGHT_THEMES: readonly string[] = THEME_CATALOG.filter((theme) => theme.mode === "light").map(({ id }) => id);
export const VALID_THEMES: readonly string[] = THEME_CATALOG.map(({ id }) => id);

export const USER_THEME_OPTIONS = THEME_CATALOG.map(({ id, label, description, dot, dotBorder, ring }) => ({
  id, label, description, dot, dotBorder, ring,
}));

export const ADMIN_THEME_OPTIONS = THEME_CATALOG.map(({ id, label, description, accent, bg, sidebar }) => ({
  id, name: label, desc: description, accent, bg, sidebar,
}));

/** 主题合法性收敛：已下线/未知主题 → 默认主题 */
export function normalizeTheme(theme: string | null | undefined): string {
  return theme && VALID_THEMES.includes(theme) ? theme : DEFAULT_THEME;
}

/**
 * 兼容旧偏好的明暗推断。只在用户尚未保存独立模式偏好时使用，
 * 不参与后续主题切换，避免主题 key 再次绑死明暗模式。
 */
export function modeForTheme(theme: string): ThemeMode {
  return LIGHT_THEMES.includes(normalizeTheme(theme)) ? "light" : "dark";
}

export function normalizeThemeModePreference(value: string | null | undefined): ThemeModePreference | null {
  if (THEME_MODE_PREFERENCES.includes(value as ThemeModePreference)) {
    return value as ThemeModePreference;
  }
  return null;
}

export function normalizePlatformAppearance(themeValue: string | null | undefined, modeValue: string | null | undefined) {
  const theme = normalizeTheme(themeValue);
  const mode = theme === themeValue ? normalizeThemeModePreference(modeValue) : null;
  return { theme, theme_mode: mode ?? DEFAULT_MODE_PREFERENCE };
}

export function resolveThemeMode(_preference: ThemeModePreference, systemPrefersDark: boolean): ThemeMode {
  return systemPrefersDark ? "dark" : "light";
}

/** 将系统明暗映射为单色主题：柔光白永远保持白色。 */
export function resolveThemeModeForTheme(
  theme: string,
  _preference: ThemeModePreference,
  _systemPrefersDark: boolean,
): ThemeMode {
  return modeForTheme(theme);
}

/**
 * 主题选择与实际渲染保持一一对应。主页、登录抽屉和登录后的应用界面
 * 都读取同一个稳定主题 key，避免系统明暗状态替换用户选定的主题。
 */
export function resolveRenderedTheme(
  theme: string,
  _preference: ThemeModePreference,
  _mode: ThemeMode,
): string {
  return normalizeTheme(theme);
}

/** 手机竖屏及触屏手机横屏使用独立排版。 */
export const PHONE_VIEWPORT = "(max-width: 640px), (pointer: coarse) and (orientation: landscape) and (max-height: 500px) and (max-width: 960px)";
