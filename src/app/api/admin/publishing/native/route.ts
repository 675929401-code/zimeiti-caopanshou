import { NextRequest, NextResponse } from "next/server";
import { PublishingPlatformMetadataSchema } from "@/lib/publishing-generic-contract";
import { NATIVE_OFFICIAL_API_PLATFORMS } from "@/lib/publishing-native";
import { readPublishingScene, publishingSceneNote } from "@/lib/publishing-platform-scene";
import { readNativePublishingPlatformDirectory } from "@/lib/server/native-operations-service";
import { getSupabase } from "@/lib/api-middleware";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { readPublishingNativeStatus } from "@/lib/server/publishing-native-status";
import { publishingFailure } from "@/lib/server/publishing-service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    let ownerId = "";
    for (const capability of ["integrations.manage", "packages.manage"] as const) {
      const access = await authorizeAdminCapability(request, capability, { requireStepUp: false, operation: "publishing_native_metadata_read" });
      if (!access.ok) { access.response.headers.set("Cache-Control", "private, no-store"); return access.response; }
      ownerId = access.actor.userId;
    }
    if (request.nextUrl.searchParams.get("view") === "platforms") {
      const directory = await readNativePublishingPlatformDirectory(getSupabase(), ownerId);
      const platforms = directory.map((row: Record<string, unknown>) => {
        const key = String(row.platform);
        const metadata = PublishingPlatformMetadataSchema.parse(row);
        const project = (kind: "browser" | "official" | "generic", connectionAllowed: boolean, publishAllowed: boolean) => {
          const { modes, maxTitle, maxImages, delivery, videoCoverRequired } = readPublishingScene(key, kind, metadata);
          return { delivery, connectionAllowed, publishAllowed, modes, maxTitle, maxImages, videoCoverRequired };
        };
        const channels = Array.isArray(row.channels) && row.channels.length
          ? row.channels.map(channel => project(channel.transport === "browser_plugin" ? "browser" : "official", channel.connectionAllowed === true, channel.publishAllowed === true))
          : [project("generic", row.nativeConnectionAllowed === true, row.nativePublishAllowed === true)];
        return { key, name: NATIVE_OFFICIAL_API_PLATFORMS.find(item => item.platform === key)?.name || key,
          region: row.providerEnvironment === "international" ? "international" : "domestic",
          metadataVerified: row.metadataVerified === true, channels, note: row.nativeExecutionBlocked === true && typeof row.nativeReason === "string" ? row.nativeReason : publishingSceneNote(key) };
      });
      return NextResponse.json({ platforms }, { headers });
    }
    const billing = await authorizeAdminCapability(request, "billing.view", { requireStepUp: false, operation: "publishing_native_counts_read" });
    // Do not perform unscoped count queries without the accounting read capability.
    return NextResponse.json(await readPublishingNativeStatus(getSupabase(), { includeCounts: billing.ok }), { headers });
  } catch (error) { const result = publishingFailure(error); return NextResponse.json(result.body, { status: result.status, headers }); }
}
