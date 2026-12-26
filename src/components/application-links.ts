"use client";

import { DEFAULT_MARKETPLACE_NAVIGATION, type MarketplaceNavigationEntry } from "@/lib/marketplace-navigation-version";
import { featurePermissionForPath } from "@/lib/member-permissions";
import { TOOL_TABS } from "@/app/tools/toolbox-tabs";

export type AppLink = { key: string; label: string; route: string; children?: AppLink[]; external?: boolean };
const commerce: AppLink[] = [
  { key: "clone", label: "视频复刻", route: "/commerce/toolbox/depth-video-clone?choose=1" },
  { key: "detail", label: "商详套图", route: "/commerce/toolbox/ecommerce-image-set" },
  { key: "sale", label: "带货视频", route: "/commerce/toolbox/video-generation" },
  { key: "product", label: "商品图片", route: "/commerce/toolbox/image-generation" },
];
const tools = TOOL_TABS.map(t => ({ key: "tool-" + t.id, label: t.label, route: "/tools?tab=" + t.id }));
export const compactNames: Record<string, string> = {
  marketplace: "广场", storyboard_workbench: "分镜", create: "视频", voice: "声音", cover: "封面",
  youcai: "漫剧", commerce_agent: "带货", publish_center: "发布", toolbox: "工具",
};

// Preserve published positions, even for an entry that also exists as a tool tab.
// Only legacy shortcuts are deduplicated against the managed destinations.
export function applicationLinks(entries: readonly MarketplaceNavigationEntry[], allowed: ReadonlySet<string>, extra: AppLink[]) {
  const links: AppLink[] = [];
  const seen = new Set<string>();
  const add = (item: AppLink) => {
    seen.add(item.route);
    item.children?.forEach(child => seen.add(child.route));
    links.push(item);
  };
  for (const item of entries) {
    if (!item.enabled || !allowed.has(item.featureKey)) continue;
    add({ ...item, children: item.route === "/tools" ? tools : item.route === "/commerce" ? commerce : undefined });
  }
  // Supplement the published directory without resurrecting disabled primary applications.
  for (const item of extra) {
    if (seen.has(item.route)) continue;
    const needed = featurePermissionForPath(item.route.split(/[?#]/)[0]);
    if (needed && !allowed.has(needed)) continue;
    if (entries.some(e => e.route === item.route) || DEFAULT_MARKETPLACE_NAVIGATION.some(e => e.route === item.route)) continue;
    if (needed && !links.some(link => entries.some(e => e.key === link.key && e.featureKey === needed))) continue;
    if (!needed && !allowed.has("marketplace")) continue;
    add(item);
  }
  return links;
}
