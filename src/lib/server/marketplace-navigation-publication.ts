import "server-only";

import {
  DEFAULT_MARKETPLACE_NAVIGATION,
  validateMarketplaceNavigation,
  type MarketplaceNavigationState,
  type MarketplaceNavigationVersion,
} from "@/lib/marketplace-navigation-version";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

type StoredVersion = {
  revision: number;
  base_revision: number;
  source_revision: number | null;
  kind: "draft" | "publish" | "rollback";
  created_at: string;
  entries: unknown;
};

const initial: MarketplaceNavigationVersion = {
  revision: 0, baseRevision: 0, sourceRevision: null, kind: "initial",
  createdAt: null, entries: [...DEFAULT_MARKETPLACE_NAVIGATION],
};

function versionMetadata(row: StoredVersion) {
  return {
    revision: row.revision, baseRevision: row.base_revision, sourceRevision: row.source_revision,
    kind: row.kind, createdAt: row.created_at,
  };
}

function version(row: StoredVersion | null): MarketplaceNavigationVersion | null {
  if (!row) return null;
  const entries = validateMarketplaceNavigation(row.entries);
  if (!entries) throw new Error("NAVIGATION_INVALID_STORED_VERSION");
  return { ...versionMetadata(row), entries };
}

export async function readMarketplaceNavigation(admin: boolean): Promise<MarketplaceNavigationState> {
  const { data, error } = await getSupabaseAdminClient().rpc("read_marketplace_navigation_state", { p_admin: admin });
  if (error) {
    const missingMigration = error.code === "PGRST202" &&
      error.message.includes("public.read_marketplace_navigation_state");
    if (!admin && missingMigration) return { published: initial, draft: null, history: [] };
    throw new Error(missingMigration ? "NAVIGATION_MIGRATION_NOT_READY" : "NAVIGATION_STATE_UNAVAILABLE");
  }
  const state = data as { published: StoredVersion | null; draft: StoredVersion | null; history: StoredVersion[] };
  return {
    published: version(state.published) ?? initial,
    draft: version(state.draft),
    history: [
      ...state.history.map(versionMetadata),
      { revision: 0, baseRevision: 0, sourceRevision: null, kind: "initial", createdAt: null },
    ],
  };
}
