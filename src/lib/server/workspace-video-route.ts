import { toApisWorkspaceRoute } from "@/lib/toapis-video-contract";
import { withVideoWorkspaceDurations } from "@/lib/video-workspace-durations";
import { buildVideoRoutingSnapshot } from "@/lib/video-routing-snapshot";

// All candidates come from the live row. An old order can use the unexpanded
// duration grid, but cannot restore a deleted credential, group or tariff.
export function workspaceVideoRoute<T extends Record<string, unknown>>(
  row: T, prior?: { endpoint: unknown; version: unknown },
): T {
  const routed = toApisWorkspaceRoute(row, Boolean(prior), prior?.endpoint);
  const expanded = withVideoWorkspaceDurations(routed);
  if (!prior || expanded === routed) return expanded;
  return prior.version && buildVideoRoutingSnapshot(expanded).configVersion === prior.version
    ? expanded : routed;
}
