export type AgentCatalogPreview = {
  id: string;
  name: string;
  description: string;
  categoryKey: string;
  categoryLabel: string;
};

export function isPublishedAgentPreview(
  agent: { category?: unknown; user_access?: unknown; is_active?: unknown },
  category: { name: string; visibility?: string | null; is_active?: boolean | null },
) {
  if (category.is_active === false || category.visibility === "private" || agent.user_access === "hidden") return false;
  if (agent.is_active === false && agent.user_access !== "view_only") return false;
  if (category.name === "自用" || String(agent.category ?? "").trim() === "自用") {
    return category.visibility === "view_only" && agent.user_access === "view_only";
  }
  return agent.user_access === "view_only" || category.visibility === "view_only";
}
