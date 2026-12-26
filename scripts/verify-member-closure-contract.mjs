#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const checks = [];

function check(name, condition) {
  assert.ok(condition, name);
  checks.push(name);
}

const registrationRoute = read("src/app/api/auth/register/route.ts");
const registrationMigration = read("supabase/migrations/20260930130000_invited_registration_session_authority.sql");
const triggerCompatMigration = read("supabase/migrations/20260930132500_invited_registration_trigger_compat.sql");
const notificationMigration = read("supabase/migrations/20260930131500_wallet_notification_delivery.sql");
const accountNotifications = read("src/components/account-notification-center.tsx");
const announcementPopup = read("src/components/announcement-popup.tsx");
const dialogQueue = read("src/lib/client-dialog-queue.ts");
const creditsRoute = read("src/app/api/admin/credits/route.ts");
const cashRoute = read("src/app/api/admin/cash/route.ts");
const userNotificationsRoute = read("src/app/api/notifications/user/route.ts");
const adminUsersRoute = read("src/app/api/admin/users/route.ts");
const adminLoginLogsRoute = read("src/app/api/admin/login-logs/route.ts");
const profilePage = read("src/app/profile/page.tsx");
const appPage = read("src/app/page.tsx");

check("registration uses atomic invited RPC", registrationRoute.includes("register_site_member_atomic")
  && read("supabase/migrations/20261129110000_platform_registration_rewards.sql").includes("result:=public.register_invited_user_secure_atomic("));
check("registration confirms authoritative session", registrationRoute.includes("issueUserAuthSession"));
check("registration audit does not copy invitation secret", !/details:[^\n]+invitationCode/u.test(registrationRoute.replace("invitationCode ? '邀请码已验证' : '自主注册'", "'registration channel'")));
check("registration keeps exact invitation attribution", registrationMigration.includes("invitation_code_snapshot"));
check("registration writes first session", registrationMigration.includes("user_auth_sessions"));
check(
  "registration is compatible with legacy session trigger",
  /IF NOT EXISTS \([\s\S]*?FROM public\.user_auth_sessions[\s\S]*?INSERT INTO public\.user_auth_sessions/u.test(triggerCompatMigration),
);
check("notification delivery has durable dedupe index", notificationMigration.includes("user_notifications_dedupe_key_unique"));
check("notification delivery RPC is server only", /REVOKE ALL ON FUNCTION public\.enqueue_user_notification_once[\s\S]*?FROM PUBLIC, anon, authenticated/u.test(notificationMigration));
check("credit gift enqueues notification", creditsRoute.includes("enqueueUserNotificationOnce"));
check("credit committed-pending outcome is explicit", creditsRoute.includes("committed_notification_pending"));
check("cash gift enqueues notification", cashRoute.includes("enqueueUserNotificationOnce"));
check("cash committed-pending outcome is explicit", cashRoute.includes("committed_notification_pending"));
check("user notification list has success contract", userNotificationsRoute.includes("success: true"));
check("user notification read is owner scoped", /eq\("user_id", userId\)[\s\S]*?eq\("is_read", false\)/u.test(userNotificationsRoute));
check("admin user timestamp stays ISO", adminUsersRoute.includes("lastActive: u.last_sign_in_at || ''"));
check("login today window uses Beijing day", adminLoginLogsRoute.includes("beijingCalendarDayWindowStart"));
check("profile supports direct notification tab", /case "notifications": case "feedback": return value;/u.test(profilePage) && /activeTab === "notifications"\) void loadUserNotifications\(\)/u.test(profilePage));

const reminder = read("src/components/push-notification-card.tsx");
const dialogTheme = read("src/app/dialog-theme.css");
check("compact reminder keeps a viewport safe width", reminder.includes("push-notification-reminder")
  && /\.push-notification-reminder\[data-platform-popup\]\s*\{[^}]*width:\s*min\(22\.5rem, calc\(100vw - 3rem\)\)/u.test(dialogTheme));
for (const [channel, component] of [["account", accountNotifications], ["announcement", announcementPopup]]) {
  check(channel + " reminder uses shared compact component", component.includes("<PushNotificationReminder"));
  const dismiss = component.match(/onDismiss=\{\(\) => \{([\s\S]*?)\}\}/u)?.[1] || "";
  check(channel + " temporary dismissal does not mark read",
    dismiss.includes('dismissReminder("' + channel + '"') && dismiss.includes("queueToast(null)") && !/mark\w*Read|acknowledge|fetch\(/iu.test(dismiss));
}
check("offline unread starts as account toast", /backlogLoad[\s\S]*?unreadItems\.length > 0 && !toastIdRef\.current[\s\S]*?queueToast\(unreadItems\[0\]\.id\)/u.test(accountNotifications));
check("online account push uses compact toast", /if \(newlyArrived\)[\s\S]*?queueToast\(newlyArrived\.id\)/u.test(accountNotifications));
check("account detail close restores unread toast", /releaseAppDialog\("account"\)[\s\S]*?queueToast\(current && [\s\S]*?: unread\?\.id \|\| null\)/u.test(accountNotifications));
check("account receipt failure remains visible", /catch \(markError\)[\s\S]*?setError/u.test(accountNotifications) && accountNotifications.includes('role="alert"'));
check("offline unread announcement starts as reminder", /backlogLoad[\s\S]*?queueToast\(nextReminder\(items\)\)/u.test(announcementPopup));
check("online announcement push uses compact toast", /if \(allowAutoOpen && newlyPushed\)[\s\S]*?queueToast\(newlyPushed\)/u.test(announcementPopup));
check("announcement detail close restores unread toast", /queueToast\(pending \|\| \(selected && !dismissedRemindersRef\.current\.has\(deliveryKey\(selected\)\)[\s\S]*?nextReminder\(available\)/u.test(announcementPopup));
check("announcement receipt failure remains visible", /const markSelectedRead = async[\s\S]*?setActionError\(error/u.test(announcementPopup) && announcementPopup.includes('role="alert"'));
check("full dialogs share one queue owner", dialogQueue.includes("data-app-dialog-owner"));
check("account participates in dialog queue", accountNotifications.includes("claimAppDialog(\"account\")"));
check("announcement participates in dialog queue", announcementPopup.includes("claimAppDialog(\"announcement\", priority)"));
check("trial dialog waits behind unread messages", appPage.includes("deferredTrialDialogRef") && appPage.includes("claimAppDialog(\"trial\")"));

const evidence = {
  verifier: "member-closure-contract",
  checkedAt: new Date().toISOString(),
  passed: true,
  checkCount: checks.length,
  checks,
  databaseWrites: 0,
  productionWrites: 0,
  paidModelCalls: 0,
};
const evidenceDir = path.join(root, ".codex-evidence", "member-closure");
fs.mkdirSync(evidenceDir, { recursive: true });
fs.writeFileSync(path.join(evidenceDir, "contract.json"), `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
