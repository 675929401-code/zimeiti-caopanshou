import { memberDirectoryResponse } from "@/lib/server/member-directory-response";
import { NextRequest, NextResponse } from "next/server";
import { authorizeToken, getTokenFromHeaders } from "@/lib/auth";
import { marketplaceNavigationForMember } from "@/lib/marketplace-navigation-version";
import { readMarketplaceNavigation } from "@/lib/server/marketplace-navigation-publication";
import { readMemberPermissionSnapshot } from "@/lib/server/member-permission-authority";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET(request: NextRequest) {
  const token = getTokenFromHeaders(request.headers);
  if (!token) return NextResponse.json({ code: "UNAUTHENTICATED" }, { status: 401, headers });
  const authorization = await authorizeToken(token);
  if (!authorization.ok) return NextResponse.json({ code: authorization.code }, { status: authorization.status, headers });

  try {
    const permissions = await readMemberPermissionSnapshot(authorization.actor.userId, { knownRole: authorization.actor.role });
    if (permissions.authorityStatus === "unavailable") {
      return NextResponse.json({ code: "MEMBER_PERMISSION_AUTHORITY_UNAVAILABLE" }, { status: 503, headers });
    }
    if (!permissions.integrityValid) {
      return NextResponse.json({ code: "MEMBER_PERMISSION_INTEGRITY_INVALID" }, { status: 403, headers });
    }
    const { published } = await readMarketplaceNavigation(false);
    // Workbenches, including direct visits to publishing, share one authenticated projection.
    if (request.nextUrl.searchParams.get("surface") === "rail") {
      const allowed = new Set(permissions.featureNavigationKeys);
      return memberDirectoryResponse(request, {
        userId: authorization.actor.userId,
        revision: published.revision,
        entries: marketplaceNavigationForMember(published.entries).filter(entry => allowed.has(entry.featureKey)),
      });
    }
    return memberDirectoryResponse(request, {
      revision: published.revision,
      entries: marketplaceNavigationForMember(published.entries),
    });
  } catch {
    return NextResponse.json({ code: "NAVIGATION_STATE_UNAVAILABLE" }, { status: 503, headers });
  }
}
