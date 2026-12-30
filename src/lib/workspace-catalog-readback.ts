import type { WorkspaceModelSurface } from "@/lib/workspace-model-policy";

const sources: Partial<Record<WorkspaceModelSurface, { kind: "image" | "video"; surface: string; href: string }>> = {
  "cover-studio": { kind: "image", surface: "cover-studio", href: "/cover" },
  "commerce-generation-video": { kind: "video", surface: "commerce-generation-video", href: "/commerce" },
  "commerce-video": { kind: "video", surface: "commerce-agent", href: "/commerce" },
  "video-page": { kind: "video", surface: "video-page", href: "/video" },
  "storyboard-image": { kind: "image", surface: "storyboard-workbench", href: "/storyboard-workbench" },
  "storyboard-video": { kind: "video", surface: "storyboard-workbench", href: "/storyboard-workbench" },
  "free-canvas-image": { kind: "image", surface: "free-canvas", href: "/youcai/free-canvas" },
  "free-canvas-video": { kind: "video", surface: "free-canvas", href: "/youcai/free-canvas" },
  "film-studio-image": { kind: "image", surface: "film-studio", href: "/tools/film-studio" },
  "film-studio-video": { kind: "video", surface: "film-studio", href: "/tools/film-studio" },
};

export function workspaceCatalogReadbackSource(surface: string) {
  return Object.hasOwn(sources, surface) ? sources[surface as WorkspaceModelSurface] : undefined;
}

export type WorkspacePublication =
  | { status: "published"; version: number }
  | { status: "unversioned" }
  | { status: "unavailable" };

export type WorkspaceCatalogReadbackModel = { id: string; displayName: string; variantLabel: string; selectable: boolean; unavailableReason?: string };

type Assignment = {publicId: string; assigned: boolean; visibleNow: boolean; name: string; order: number | null};
export function compareWorkspaceDirectory(assigned: Assignment[], models: WorkspaceCatalogReadbackModel[]) {
  const expected = assigned.filter(m => m.assigned && m.visibleNow);
  const byId = new Map(expected.map(m => [m.publicId, m]));
  const received = new Set(models.map(m => m.id));
  const missing = expected.filter(m => !received.has(m.publicId)).map(m => m.name);
  const extra = models.filter(m => !byId.has(m.id)).map(m => m.displayName);
  // Only pinned positions are controlled by the administrator. The tail may
  // follow runtime health and usage, independent of the pool's fallback order.
  const wrongOrder = expected.filter(m => m.order !== null).some((m,i) => models[i]?.id !== m.publicId);
  const duplicate = models.length !== received.size;
  const ok = !missing.length && !extra.length && !wrongOrder && !duplicate;
  const unavailable = models.filter(m => !m.selectable).length;
  const summary = ok ? "已核对前台目录和指定顺序" + (unavailable ? "，其中 "+unavailable+" 个在此工作台不可选" : "")
    : [missing.length && "前台未显示 "+missing.length+" 个", extra.length && "前台多出 "+extra.length+" 个",
      duplicate && "前台有重复模型", wrongOrder && "指定顺序有差异"].filter(Boolean).join("，");
  return {ok, missing, extra, summary};
}
