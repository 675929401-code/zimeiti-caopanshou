import {readCardEditExpiry} from '@/lib/server/commerce-edit-session';
import { isEngineeringSession, localSuperAdmin } from "@/lib/server/local-admin-engineering";
import { NextRequest, NextResponse } from "next/server";
import { authorizeAdminToken } from "@/lib/admin-auth";
import { getTokenFromHeaders } from "@/lib/auth";
import {
  ADMIN_PERMISSION_CATALOG,
  ADMIN_TAB_PERMISSIONS,
  adminPermissionCatalogForSelf,
  canAccessAdminTab,
} from "@/lib/admin-governance";
import {
  readAdminAccessSnapshot,
  readAdminMaintenanceLockSnapshot,
  readAdminStepUpSnapshot,
  getAdminStepUpToken,
} from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

export async function GET(request: NextRequest) {
  const authorization = await authorizeAdminToken(getTokenFromHeaders(request.headers));
  if (!authorization.ok) {
    return NextResponse.json(
      { error: authorization.error, code: authorization.code },
      { status: authorization.status },
    );
  }

  const access = await readAdminAccessSnapshot(authorization.actor.userId);
  if (access.authorityStatus !== "ready" || !access.integrityValid) {
    return NextResponse.json(
      {
        error: "后台授权档案尚未就绪或完整性校验失败",
        code: "ADMIN_AUTHORITY_NOT_READY",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const isSuperAdmin = access.adminLevel === "super_admin";
  const engineeringAvailable = localSuperAdmin(request, access);
  const maintenanceLock = isSuperAdmin ? await readAdminMaintenanceLockSnapshot() : null;
  const grantedCatalog = ADMIN_PERMISSION_CATALOG.filter((permission) =>
    access.permissionKeys.includes(permission.key),
  );
  const stepUpPermission = grantedCatalog.find((permission) => permission.stepUpRequired)?.key;
  const stepUp = stepUpPermission
    ? await readAdminStepUpSnapshot(request, authorization.actor.userId, stepUpPermission)
    : { status: "missing" as const, expiresAt: null, authMethod: null, sessionId: null };
  let managementPasswordSet = false;
  if (isSuperAdmin) {
    const { data } = await getSupabaseAdminClient()
      .from("platform_settings")
      .select("setting_value")
      .in("setting_key", ["operation_password", "operation_password_hash"]);
    managementPasswordSet = Array.isArray(data) && data.some((row) => Boolean(row.setting_value));
  }

  const tabAccess = Object.fromEntries(
    Object.keys(ADMIN_TAB_PERMISSIONS)
      .filter((tab) => canAccessAdminTab(tab, access.adminLevel, access.permissionKeys))
      .map((tab) => [tab, true]),
  );

  return NextResponse.json({
    access: {
      authorityStatus: access.authorityStatus,
      integrityValid: access.integrityValid,
      adminLevel: access.adminLevel,
      permissionKeys: access.permissionKeys,
      revision: access.revision,
      profileActive: access.profileActive,
      updatedAt: access.updatedAt,
    },
    localEngineering: {
      available: engineeringAvailable,
      active: engineeringAvailable && stepUp.status === "ready" && isEngineeringSession(getAdminStepUpToken(request)),
    },
    cardEditExpiresAt:await readCardEditExpiry(request,authorization.actor.userId,access,'prompts.view'),
    stepUp: { status: stepUp.status, expiresAt: stepUp.expiresAt, authMethod: stepUp.authMethod },
    maintenanceLock: {
      status: maintenanceLock?.status || "inactive",
      enabled: maintenanceLock?.enabled || false,
      revision: maintenanceLock?.revision || 0,
      enabledAt: maintenanceLock?.enabledAt || null,
      expiresAt: maintenanceLock?.expiresAt || null,
      enableReason: maintenanceLock?.enableReason || "",
      disabledAt: maintenanceLock?.disabledAt || null,
      disableReason: maintenanceLock?.disableReason || "",
      maxDurationMinutes: maintenanceLock?.maxDurationMinutes || 0,
    },
    tabAccess,
    managementPasswordSet,
    catalog: adminPermissionCatalogForSelf(access.permissionKeys, access.adminLevel),
  }, { headers: { "Cache-Control": "no-store" } });
}
