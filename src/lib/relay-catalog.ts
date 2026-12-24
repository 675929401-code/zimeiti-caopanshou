import { relayTier } from "./suanlicheng-jimeng";

export const SECURE_SKILL_ORIGIN = "https://token.secure-skill.com";
export const SECURE_SKILL_MODELS_URL = SECURE_SKILL_ORIGIN + "/v1/models";

export type CatalogChange = {
  kind: "candidate" | "appeared" | "missing" | "group_review";
  model: string;
  scope: string;
};

export type CatalogCheck = {
  checkedAt: string;
  checked: number;
  failed: number;
  skipped: number;
  observed: number;
  baselineSaved: boolean;
  changes: CatalogChange[];
  failures: Array<{ scope: string; reason: string }>;
};

export function catalogDelta(scope: string, local: string[], remote: string[], previous?: string[]): CatalogChange[] {
  const known = new Set(local), visible = new Set(remote), before = previous ? new Set(previous) : undefined;
  return [
    ...remote.filter(id => !known.has(id) || Boolean(before && !before.has(id))).map(model =>
      ({ kind: before && !before.has(model) ? "appeared" : "candidate", model, scope } as const)),
    ...[...new Set([...local, ...(previous ?? [])])].filter(id => !visible.has(id)).map(model =>
      ({ kind: before?.has(model) ? "missing" : "group_review", model, scope } as const)),
  ];
}

// Keep the general identifier grammar narrow. A relay-specific SKU is valid
// only under its registered origin, including exact spacing and case.
export function isRelayCatalogId(id: unknown, origin: string): id is string {
  return typeof id === "string" && !/^sk-/iu.test(id)
    && (/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/u.test(id) || Boolean(relayTier(origin, id)));
}

export function parseRelayModelIds(value: unknown, origin = SECURE_SKILL_ORIGIN): string[] {
  if (!value || typeof value !== "object") throw Error("CATALOG_FORMAT");
  const payload = value as Record<string, unknown>;
  if (payload.error || payload.success === false || !Array.isArray(payload.data) || !payload.data.length || payload.data.length > 2000
    || payload.has_more || payload.next || payload.next_cursor || payload.next_page_token) throw Error("CATALOG_INCOMPLETE");
  const ids = payload.data.map((model: unknown) => {
    const id = model && typeof model === "object" && "id" in model ? model.id : undefined;
    if (!isRelayCatalogId(id, origin)) throw Error("CATALOG_MODEL_ID");
    return id;
  });
  return [...new Set(ids)].sort();
}
