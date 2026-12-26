// Operate on the permission-filtered catalog only. Do not fetch a parallel list.
export function chooseHomeAgents<T extends { id: string }>(
  catalog: T[], category: (item: T) => string, preferred: string[], limit: number,
): T[] {
  const available = new Map(catalog.map(item => [item.id, item]));
  const chosen = new Map<string, T>();
  const seen = new Set<string>();
  function add(item: T) {
    if (chosen.size >= limit || chosen.has(item.id)) return;
    chosen.set(item.id, item);
    seen.add(category(item));
  }
  for (const id of preferred) {
    const item = available.get(id);
    if (item) add(item);
    if (chosen.size >= Math.ceil(limit / 2)) break;
  }
  for (const item of catalog) if (!seen.has(category(item))) add(item);
  for (const item of catalog) add(item);
  return Array.from(chosen.values());
}

export function navigationOverflow(contentWidth: number, viewport: number, rail = viewport) {
  return contentWidth - Math.max(rail, viewport) > 2;
}

export type HomeLayout = "studio" | "library";
export function validHome(value: string | null): HomeLayout | undefined {
  return value === "studio" || value === "library" ? value : undefined;
}
