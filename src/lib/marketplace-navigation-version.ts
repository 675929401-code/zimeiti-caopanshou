import { PRIMARY_NAVIGATION, isPrimaryNavigationKey, type PrimaryNavigationKey } from "@/lib/marketplace-navigation";

export type MarketplaceNavigationEntry = {
  key: string;
  label: string;
  featureKey: PrimaryNavigationKey;
  route: string;
  enabled: boolean;
};

export type MarketplaceNavigationVersion = {
  revision: number;
  baseRevision: number;
  sourceRevision: number | null;
  kind: "initial" | "draft" | "publish" | "rollback";
  createdAt: string | null;
  entries: MarketplaceNavigationEntry[];
};

export type MarketplaceNavigationState = {
  published: MarketplaceNavigationVersion;
  draft: MarketplaceNavigationVersion | null;
  history: Omit<MarketplaceNavigationVersion, "entries">[];
};

export const DEFAULT_MARKETPLACE_NAVIGATION: readonly MarketplaceNavigationEntry[] = PRIMARY_NAVIGATION.map(
  ({ key, label, route }) => ({ key, label, route, featureKey: key, enabled: true }),
);

// Each available destination already has a matching page and API permission boundary.
export const MARKETPLACE_NAVIGATION_DESTINATIONS: readonly {
  label: string; route: string; featureKey: PrimaryNavigationKey;
}[] = [
  ...PRIMARY_NAVIGATION.map(({ key, label, route }) => ({ featureKey: key, label, route })),
  { label: "智能分段", route: "/tools?tab=segment", featureKey: "toolbox" },
  { label: "文字排版", route: "/tools?tab=format", featureKey: "toolbox" },
  { label: "创作历史", route: "/media-history", featureKey: "marketplace" },
  { label: "带货画布", route: "/commerce/canvas", featureKey: "commerce_agent" },
  { label: "带货教程", route: "/commerce/help", featureKey: "commerce_agent" },
  { label: "漫剧自由画布", route: "/youcai/free-canvas", featureKey: "youcai" },
];

const destinationPermissions = new Map(MARKETPLACE_NAVIGATION_DESTINATIONS.map(
  ({ route, featureKey }) => [route, featureKey],
));

const builtinNavigation = new Map(DEFAULT_MARKETPLACE_NAVIGATION.map((entry) => [entry.key, entry]));
const addedKey = /^entry_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export function validateMarketplaceNavigation(value: unknown): MarketplaceNavigationEntry[] | null {
  if (!Array.isArray(value) || value.length < builtinNavigation.size || value.length > 40) return null;
  const seen = new Set<string>();
  const entries: MarketplaceNavigationEntry[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    const { key, label, route, featureKey, enabled } = entry as Partial<MarketplaceNavigationEntry>;
    if (typeof key !== "string" || seen.has(key) || typeof label !== "string" ||
      label.trim().length < 1 || label.trim().length > 32 || /[\p{Cc}\p{Cf}]/u.test(label) ||
      typeof route !== "string" || typeof featureKey !== "string" || !isPrimaryNavigationKey(featureKey) ||
      typeof enabled !== "boolean" || destinationPermissions.get(route) !== featureKey) return null;

    const builtin = builtinNavigation.get(key);
    if (builtin ? builtin.featureKey !== featureKey || builtin.route !== route : !addedKey.test(key)) return null;
    if (key === "marketplace" && !enabled) return null;
    seen.add(key);
    entries.push({ key, label: label.trim(), route, featureKey, enabled });
  }

  return DEFAULT_MARKETPLACE_NAVIGATION.every(({ key }) => seen.has(key)) ? entries : null;
}

export function marketplaceNavigationForMember(
  entries: readonly MarketplaceNavigationEntry[],
  grantedKeys: Iterable<string>,
) {
  const allowed = new Set(grantedKeys);
  return allowed.has("marketplace") ? entries.filter((item) => item.enabled && allowed.has(item.featureKey)) : [];
}
