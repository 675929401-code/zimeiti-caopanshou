import { NextRequest, NextResponse } from "next/server";
import { readMarketplaceLayout, serializeMarketplaceLayout } from "@/lib/marketplace-layout";
import { INVITATION_NAV_COPY_RULE, isInvitationNavCopy } from "@/lib/invitation-nav-copy";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

export const dynamic = "force-dynamic";
const settingsKey = "page_layout";
const headers = { "Cache-Control": "no-store, max-age=0" };

async function readLayoutSettings() {
  const client = getSupabaseAdminClient();
  const { data, error } = await client.from("platform_settings").select("setting_key,setting_value")
    .in("setting_key", [settingsKey, "card_layout"]);
  if (error) throw error;
  const rows = (data || []) as { setting_key: string; setting_value: string | null }[];
  const settings = new Map(rows.map(row => [row.setting_key, row.setting_value]));
  return { client, page: settings.get(settingsKey), legacy: settings.get("card_layout") };
}

export async function GET(request: NextRequest) {
  try {
    if (request.nextUrl.searchParams.get("view") === "categories") {
      const access = await authorizeAdminCapability(request, "brand.settings.manage", {
        operation: "brand_layout_categories_read", requireStepUp: true,
      });
      if (!access.ok) return access.response;
      const { data, error } = await getSupabaseAdminClient().from("categories").select("id,name,icon,independent_member_access")
        .eq("is_active", true).in("visibility", ["normal", "view_only"]).neq("name", "自用").order("sort_order");
      if (error) throw error;
      return NextResponse.json({ categories: data || [] }, { headers });
    }
    const { page, legacy } = await readLayoutSettings();
    return NextResponse.json({ layout: readMarketplaceLayout(page, legacy) }, { headers });
  } catch (error) {
    console.error("[layout] public read failed", error);
    return NextResponse.json({ error: "已发布布局暂不可读取" }, { status: 503, headers });
  }
}

async function writeLayout(request: NextRequest, reset: boolean) {
  const authorization = await authorizeAdminCapability(request, "brand.settings.manage", {
    operation: reset ? "brand_layout_settings_reset" : "brand_layout_settings_write",
    requireStepUp: true,
  });
  if (!authorization.ok) return authorization.response;

  const body = reset ? null : await request.json().catch(() => null);
  if (!reset && (!body?.layout || typeof body.layout !== "object" || Array.isArray(body.layout))) {
    return NextResponse.json({ error: "缺少有效的布局配置" }, { status: 400, headers });
  }
  if (!reset && Object.hasOwn(body.layout, "invitationNavCopy") && !isInvitationNavCopy(body.layout.invitationNavCopy)) {
    return NextResponse.json({ error: INVITATION_NAV_COPY_RULE }, { status: 400, headers });
  }

  try {
    const { client, page, legacy } = await readLayoutSettings();
    const desired = readMarketplaceLayout(reset ? undefined : body.layout);
    const value = serializeMarketplaceLayout(desired, page, legacy);
    const { error } = await client.from("platform_settings").upsert(
      { setting_key: settingsKey, setting_value: value, updated_at: new Date().toISOString() },
      { onConflict: "setting_key" },
    );
    if (error) throw error;
    const persisted = await readLayoutSettings();
    if (persisted.page !== value) {
      return NextResponse.json({ error: "布局已提交，读回结果不一致，请重新读取" }, { status: 409, headers });
    }
    return NextResponse.json({ success: true, layout: readMarketplaceLayout(persisted.page, persisted.legacy) }, { headers });
  } catch (error) {
    console.error("[layout] write failed", error);
    return NextResponse.json({ error: "布局保存结果暂不可确认，请重新读取" }, { status: 503, headers });
  }
}

export async function PUT(request: NextRequest) {
  return writeLayout(request, false);
}

export async function DELETE(request: NextRequest) {
  return writeLayout(request, true);
}
