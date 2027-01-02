import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

interface RuntimeIdentity {
  sourceVersion: string | null;
  buildId: string | null;
}

let runtimeIdentityCache: { expiresAt: number; value: RuntimeIdentity } | null = null;

export function readFlightRuntimeIdentity(): RuntimeIdentity {
  if (runtimeIdentityCache && runtimeIdentityCache.expiresAt > Date.now()) return runtimeIdentityCache.value;
  let sourceVersion: string | null = null;
  let buildId: string | null = null;
  try {
    const versionPath = join(process.cwd(), "public", "version.json");
    if (existsSync(versionPath)) {
      const parsed = JSON.parse(readFileSync(versionPath, "utf8")) as { sourceVersion?: unknown; version?: unknown };
      const candidate = typeof parsed.sourceVersion === "string" ? parsed.sourceVersion : parsed.version;
      if (typeof candidate === "string" && /^[A-Za-z0-9._-]{1,128}$/u.test(candidate)) sourceVersion = candidate;
    }
  } catch {
    sourceVersion = null;
  }
  try {
    const configured = process.env.LOCAL_ACCEPTANCE_PREVIEW === "true"
      ? process.env.LOCAL_VALIDATION_DIST_DIR?.trim()
      : "";
    const distDirectory = configured && new Set([".next-local-acceptance", ".next-local-acceptance-next"]).has(configured)
      && existsSync(join(process.cwd(), configured, "BUILD_ID"))
      ? configured
      : ".next";
    const buildPath = join(process.cwd(), distDirectory, "BUILD_ID");
    if (existsSync(buildPath)) {
      const candidate = readFileSync(buildPath, "utf8").trim();
      if (/^[A-Za-z0-9_-]{1,128}$/u.test(candidate)) buildId = candidate;
    }
  } catch {
    buildId = null;
  }
  const value = { sourceVersion, buildId };
  runtimeIdentityCache = { value, expiresAt: Date.now() + 10_000 };
  return value;
}
