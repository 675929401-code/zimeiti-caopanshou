import type { WorkspaceModelSurface } from "@/lib/workspace-model-policy";

const sources: Partial<Record<WorkspaceModelSurface, { kind: "image" | "video"; surface: string; href: string }>> = {
  "cover-studio": { kind: "image", surface: "cover-studio", href: "/cover" },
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

export type WorkspaceCatalogReadbackModel = { id: string; displayName: string; variantLabel: string; selectable: boolean };
