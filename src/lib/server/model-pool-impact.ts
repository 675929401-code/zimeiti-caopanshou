import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { readCurrentPlatformConfiguration } from "./platform-configuration-admin";
import { WORKSPACE_MODEL_SURFACES } from "@/lib/workspace-model-policy";

// Read only after models.manage + step-up. Never return snapshots, agent IDs or prompts.
export async function poolVersion() {
  const { data, error } = await getSupabaseAdminClient().from("model_pool_config_releases")
    .select("id,release_version").eq("is_current", true).eq("status", "published").maybeSingle();
  if (error) throw new Error("model pool version unavailable");
  return data ? { id: String(data.id), version: Number(data.release_version) } : null;
}

async function activeBindings() {
  const db = getSupabaseAdminClient();
  const counts = new Map<string, number>();
  let cursor = "";
  for (;;) {
    let query = db.from("agents").select("id,model_id").eq("is_active", true)
      .is("deleted_at", null).not("model_id", "is", null).order("id").limit(250);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    if (error || !data) throw new Error("binding read failed");
    if (!data.length) return counts;
    for (const row of data) counts.set(String(row.model_id), (counts.get(String(row.model_id)) ?? 0) + 1);
    cursor = String(data[data.length - 1].id);
  }
}

export async function poolAssignments(canSeeAgents: boolean) {
  const [counts, workspace] = await Promise.all([
    canSeeAgents ? activeBindings().catch(() => null) : null,
    readCurrentPlatformConfiguration("workspace-models").catch(() => null),
  ]);
  return (model: { id: string; model_type: string }) => {
    if (model.model_type === "text") {
      return { agentCount: counts ? counts.get(String(model.id)) ?? 0 : null };
    }
    const kind = model.model_type === "drawing" ? "image" : "video";
    const workspaces = workspace ? WORKSPACE_MODEL_SURFACES.filter(s =>
      s.kind === kind && workspace.snapshot.surfaces[s.id]?.assignedModelIds.includes(String(model.id))
    ).map(s => s.label) : null;
    return { workspaces };
  };
}
