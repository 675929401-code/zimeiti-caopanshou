import { readFileSync, existsSync, statSync } from "fs";
import { join } from "path";

function runtimeBuildDirectory() {
  const isolatedDirectory = process.env.LOCAL_ACCEPTANCE_PREVIEW === "true"
    ? process.env.LOCAL_VALIDATION_DIST_DIR?.trim()
    : "";
  const allowedIsolatedDirectories = new Set([
    ".next-local-acceptance",
    ".next-local-acceptance-next",
  ]);
  if (
    isolatedDirectory
    && allowedIsolatedDirectories.has(isolatedDirectory)
    && existsSync(join(process.cwd(), isolatedDirectory, "BUILD_ID"))
  ) {
    return isolatedDirectory;
  }
  return ".next";
}

export function readCurrentBuild() {
  try {
    const buildIdPath = join(process.cwd(), runtimeBuildDirectory(), "BUILD_ID");
    if (!existsSync(buildIdPath)) return { id: "", builtAt: null as Date | null };
    return {
      id: readFileSync(buildIdPath, "utf-8").trim(),
      builtAt: statSync(buildIdPath).mtime,
    };
  } catch {
    return { id: "", builtAt: null as Date | null };
  }
}

export function safeDeployCommitSha(value: unknown) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return /^[0-9a-f]{7,64}$/u.test(normalized) ? normalized : null;
}


export function releaseHash(buildId: string, commit: string | null, hash: unknown) {
  const revision = commit || (typeof hash === "string" && hash.trim() ? hash.trim() : "");
  if (buildId && revision) return buildId + ":" + revision;
  return buildId || revision || "unknown";
}

// The HTML response identifies the running tab even when a release lands before hydration.
export function pageReleaseHash() {
  if (process.env.NODE_ENV !== "production") return undefined;
  const buildId = readCurrentBuild().id;
  if (!buildId) return undefined;
  const commit = safeDeployCommitSha(process.env.DEPLOY_COMMIT_SHA);
  if (commit) return releaseHash(buildId, commit, null);
  try {
    const data = JSON.parse(readFileSync(join(process.cwd(), "public", "version.json"), "utf8"));
    return releaseHash(buildId, safeDeployCommitSha(data.deployCommitSha), data.hash);
  } catch {
    return buildId;
  }
}
