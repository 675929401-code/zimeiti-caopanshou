import "server-only";

import { AGENT_NAVIGATION_OPTIONS, getAgentNavigationKey, getIndependentAgentCategoryKey, isIndependentAgentCategoryKey } from "@/lib/agent-category-access";
import { requiresOwnerAgentAccess } from "@/lib/agent-catalog-lifecycle";
import { MEMBER_FEATURE_PERMISSION_OPTIONS } from "@/lib/member-permissions";
import { readMarketplaceNavigation } from "@/lib/server/marketplace-navigation-publication";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

export type MemberEntitlementResources = {
  features: (typeof MEMBER_FEATURE_PERMISSION_OPTIONS[number] & { publishedLabels: string[] })[];
  agents: { key: string; label: string; categoryNames: string[]; available?: boolean }[];
  unlinkedCategoryNames: string[];
  navigationRead: boolean;
  categoriesRead: boolean;
};

export async function readAgentPermissionLabels(keys: string[]): Promise<Map<string, string>> {
  const labels = new Map<string, string>(AGENT_NAVIGATION_OPTIONS.map(option => [option.key, option.label]));
  const independentKeys = keys.filter(isIndependentAgentCategoryKey);
  if (independentKeys.length) {
    try {
      const result = await getSupabaseAdminClient().from("member_permission_resources")
        .select("resource_key,label").eq("resource_type", "agent").in("resource_key", independentKeys);
      for (const option of result.data || []) labels.set(option.resource_key, option.label);
    } catch {
      // Labels are display metadata. Do not invalidate a committed grant or redemption.
    }
  }
  return labels;
}

export async function readMemberEntitlementResources(): Promise<MemberEntitlementResources> {
  const client = getSupabaseAdminClient();
  const [navigation, categories, agents, permissionResources] = await Promise.allSettled([
    readMarketplaceNavigation(false),
    client.from("categories").select("id,name,visibility,is_active,independent_member_access")
      .eq("is_active", true).order("sort_order", { ascending: true }).order("name", { ascending: true }),
    client.from("agents").select("id,name,category,user_access").eq("is_active", true).is("deleted_at", null),
    client.from("member_permission_resources").select("resource_key,label").eq("resource_type", "agent").like("resource_key", "category:%"),
  ]);

  const entries = navigation.status === "fulfilled" ? navigation.value.published.entries : [];
  const features = MEMBER_FEATURE_PERMISSION_OPTIONS.map(feature => ({
    ...feature,
    publishedLabels: entries.filter(entry => entry.enabled && entry.featureKey === feature.key).map(entry => entry.label),
  }));

  type Category = { id: string; name: string; visibility?: string | null; is_active?: boolean | null; independent_member_access?: boolean };
  type Agent = { id: string; name: string; category: string | null; user_access?: string | null };
  const categoriesRead = categories.status === "fulfilled" && !categories.value.error
    && agents.status === "fulfilled" && !agents.value.error;
  const registryReady = permissionResources.status === "fulfilled" && !permissionResources.value.error;
  const publicCategories = (categoriesRead ? categories.value.data as Category[] : [])
    .filter(category => category.name !== "自用" && category.visibility !== "private");
  const byName = new Map(publicCategories.map(category => [category.name, category]));
  const independent = new Map(publicCategories.flatMap(category => {
    const key = getIndependentAgentCategoryKey(category);
    return key ? [[key, category.name] as const] : [];
  }));
  const resourceRows: { resource_key: string; label: string }[] = registryReady ? permissionResources.value.data || [] : [];
  const archived = resourceRows.filter(option =>
    isIndependentAgentCategoryKey(option.resource_key) && !independent.has(option.resource_key),
  );
  const keysByCategory = new Map<string, Set<string>>();
  for (const agent of categoriesRead ? agents.value.data as Agent[] : []) {
    const name = agent.category || "通用";
    const category = byName.get(name);
    if (!category || requiresOwnerAgentAccess({ category: name, user_access: agent.user_access }, category)) continue;
    const key = getAgentNavigationKey({ ...agent, category: name }, category);
    if (!key) continue;
    const keys = keysByCategory.get(name) || new Set();
    keys.add(key);
    keysByCategory.set(name, keys);
  }

  return {
    features,
    agents: [
      ...AGENT_NAVIGATION_OPTIONS.map(option => ({
        ...option,
        categoryNames: publicCategories.filter(category => keysByCategory.get(category.name)?.has(option.key)).map(category => category.name),
      })),
      ...[...independent].map(([key, label]) => ({ key, label, categoryNames: [label] })),
      ...archived.map(option => ({ key: option.resource_key, label: option.label, categoryNames: [], available: false })),
    ],
    unlinkedCategoryNames: publicCategories.filter(category => !keysByCategory.has(category.name)).map(category => category.name),
    navigationRead: navigation.status === "fulfilled",
    categoriesRead: categoriesRead && registryReady,
  };
}
