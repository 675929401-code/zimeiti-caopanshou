import { DEFAULT_PAGE_LAYOUT, type CardLayoutConfig, type NavLayoutConfig, type PageLayoutConfig } from "@/types/coze";
import { BIP_CATEGORY, BIP_CATEGORY_LABEL, TASK_CATEGORIES } from "@/lib/business-ip/catalog";
import { isInvitationNavCopy } from "@/lib/invitation-nav-copy";

export const MARKETPLACE_LAYOUT_UPDATE = "marketplace-layout:published";
export const MARKETPLACE_LAYOUT_GROUPS = [{ key: BIP_CATEGORY, label: BIP_CATEGORY_LABEL, icon: "🧭" }, ...TASK_CATEGORIES] as const;

export function isLegacyMarketplaceGroup(group: typeof MARKETPLACE_LAYOUT_GROUPS[number], name: string) {
  return name === group.label || (group.key === BIP_CATEGORY && name === "商业定位IP");
}

export function announceMarketplaceLayout() {
  window.dispatchEvent(new Event(MARKETPLACE_LAYOUT_UPDATE));
  try { window.localStorage.setItem(MARKETPLACE_LAYOUT_UPDATE, crypto.randomUUID()); } catch { /* same-tab event still ran */ }
}

function layoutRecord(input: unknown): Record<string, unknown> | null {
  try {
    const value: unknown = typeof input === "string" ? JSON.parse(input) : input;
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

const cardChoices: Readonly<Record<string, readonly string[]>> = {
  avatarPosition: ["left", "right", "top", "top-center", "top-left", "top-right", "bottom-left", "bottom-right"],
  alignment: ["left", "center", "stretch"],
};

function pickLayoutFields<T extends object>(input: unknown, defaults: T): Partial<T> {
  const record = layoutRecord(input);
  if (!record) return {};
  return Object.fromEntries(Object.entries(defaults).flatMap(([key, fallback]) => {
    if (!Object.hasOwn(record, key)) return [];
    const value = record[key];
    if (typeof value !== typeof fallback) return [];
    if (typeof value === "number" && (!Number.isFinite(value) || Math.abs(value) > 1000)) return [];
    if (typeof value === "string") {
      if (cardChoices[key] && !cardChoices[key].includes(value)) return [];
      if (/(?:Color|Bg)$/u.test(key) && value && !/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/iu.test(value)) return [];
      if (value.length > 80) return [];
    }
    return [[key, value]];
  })) as Partial<T>;
}

// Keep published toolbar geometry within the compact homepage row.
export const MARKETPLACE_PRIMARY_NAV_LIMITS = {
  fontSize: { min: 14, max: 16 },
  containerPaddingX: { min: 0, max: 8 },
  containerPaddingY: { min: 0, max: 4 },
  iconSize: { min: 16, max: 20 },
  buttonPaddingX: { min: 2, max: 12 },
  buttonPaddingY: { min: 0, max: 4 },
  buttonGap: { min: 0, max: 8 },
  buttonBorderRadius: { min: 0, max: 12 },
} as const satisfies Partial<Record<keyof NavLayoutConfig, { min: number; max: number }>>;

export function compactMarketplaceNavigation(nav: NavLayoutConfig): NavLayoutConfig {
  const compact = { ...nav };
  for (const key of Object.keys(MARKETPLACE_PRIMARY_NAV_LIMITS) as (keyof typeof MARKETPLACE_PRIMARY_NAV_LIMITS)[]) {
    const { min, max } = MARKETPLACE_PRIMARY_NAV_LIMITS[key];
    const value = nav[key];
    const fallback = DEFAULT_PAGE_LAYOUT.nav[key];
    compact[key] = Math.max(min, Math.min(max, Number.isFinite(value) ? value : fallback));
  }
  return compact;
}

export function readMarketplaceLayout(pageLayout?: unknown, legacyCardLayout?: unknown): PageLayoutConfig {
  const page = layoutRecord(pageLayout);
  const legacy = layoutRecord(legacyCardLayout);
  const rawCard = layoutRecord(page?.card) || (!page ? layoutRecord(legacy?.card) || legacy : null);
  const rawOverrides = layoutRecord(page?.categoryOverrides);
  const overrides = Object.fromEntries(Object.entries(rawOverrides || {}).sort(([a], [b]) => a.localeCompare(b)).flatMap(([id, value]) => {
    if (!id || id.length > 128 || ["__proto__", "prototype", "constructor"].includes(id)) return [];
    const fields = pickLayoutFields(value, DEFAULT_PAGE_LAYOUT.card);
    return Object.keys(fields).length ? [[id, fields]] : [];
  }));
  return {
    card: { ...DEFAULT_PAGE_LAYOUT.card, ...pickLayoutFields(rawCard, DEFAULT_PAGE_LAYOUT.card) },
    nav: compactMarketplaceNavigation({ ...DEFAULT_PAGE_LAYOUT.nav, ...pickLayoutFields(page?.nav, DEFAULT_PAGE_LAYOUT.nav) }),
    category: { ...DEFAULT_PAGE_LAYOUT.category, ...pickLayoutFields(page?.category, DEFAULT_PAGE_LAYOUT.category) },
    ...(isInvitationNavCopy(page?.invitationNavCopy) ? {
      invitationNavCopy: {
        title: page.invitationNavCopy.title.trim(),
        firstLine: page.invitationNavCopy.firstLine.trim(),
        secondLine: page.invitationNavCopy.secondLine.trim(),
      },
    } : {}),
    ...(Object.keys(overrides).length ? { categoryOverrides: overrides } : {}),
  };
}

export function resolveMarketplaceCard(layout: PageLayoutConfig, categoryId?: string): CardLayoutConfig {
  const overrides = layout.categoryOverrides;
  return categoryId && overrides && Object.hasOwn(overrides, categoryId)
    ? { ...layout.card, ...overrides[categoryId] } : layout.card;
}

/** Keep older typography settings stored beside the card fields. */
export function serializeMarketplaceLayout(layout: PageLayoutConfig, existing?: unknown, legacy?: unknown): string {
  const prior = layoutRecord(existing);
  const inherited = layoutRecord(legacy);
  const priorCard = layoutRecord(prior?.card) || (!prior ? layoutRecord(inherited?.card) || inherited : null);
  return JSON.stringify({
    ...prior,
    ...layout,
    card: { ...priorCard, ...layout.card },
    invitationNavCopy: layout.invitationNavCopy,
    categoryOverrides: layout.categoryOverrides,
  });
}
