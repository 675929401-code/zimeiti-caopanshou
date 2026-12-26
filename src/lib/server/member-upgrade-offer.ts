import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

export const upgradeSettingsColumns =
  "revision,profile_key,price_cents,show_in_profile,popup_profile_key,popup_price_cents,show_on_trial_exhaustion,profile_headline,profile_blurb,popup_headline,popup_blurb,profile_online_checkout,popup_online_checkout,additional_profile_key,additional_price_cents,additional_online_checkout";

export function activeUpgradeTemplates(db: ReturnType<typeof getSupabaseAdminClient>) {
  return db.from("member_permission_profiles").select("profile_key,version,name,description,duration_days,credits,cash_amount,feature_navigation_keys")
    .eq("is_active", true).eq("is_selectable", true).eq("membership_status", "active").neq("profile_key", "internal_full");
}

export function readUpgradeSettings(db: ReturnType<typeof getSupabaseAdminClient>) {
  return db.from("member_upgrade_offer_settings").select(upgradeSettingsColumns).eq("singleton", true).single();
}

export type MemberCheckoutQuote = {
  kind?: "purchase" | "upgrade";
  payable_cents: number | null;
  list_cents?: number;
  credit_cents?: number | null;
  grant_points?: number;
  grant_cash?: number;
  profile_version?: number;
  offer_revision?: number;
  reason?: "not_eligible" | "source_unknown" | "price_unavailable" | "term_unavailable" | null;
};

export async function readMemberCheckoutQuote(
  db: ReturnType<typeof getSupabaseAdminClient>,
  userId: string,
  profileKey: string,
  surface: "profile" | "trial_exhausted",
) {
  const { data, error } = await db.rpc("quote_member_package_checkout", {
    p_user_id: userId, p_profile_key: profileKey, p_surface: surface,
  });
  return { data: data as MemberCheckoutQuote | null, error };
}
