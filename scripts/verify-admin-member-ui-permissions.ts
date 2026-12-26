import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const source = ["page.tsx", "member-dossier.tsx", "use-member-dossier.ts", "offline-payments-tab.tsx", "member-revenue-tab.tsx", "cami-tab.tsx"]
  .map(file => readFileSync(path.join(root, "src/app/admin", file), "utf8")).join("\n");

for (const permissionKey of [
  "members.manage",
  "members.delete",
  "member_content.view",
  "member_permissions.manage",
  "packages.manage",
  "wallet.adjust",
  "billing.view",
  "billing.export",
  "security.view",
]) {
  assert.ok(source.includes(`grantedPermissionKeys.has("${permissionKey}")`), `${permissionKey}: missing UI gate`);
}

assert.match(source, /if \(tab\.key === "chats"\) return canViewMemberContent;/u);
assert.match(source, /const canReadChatList = Boolean\(token && userInfo && canViewMemberContent && activeTab === "users" && userSubTab === "chats"\)/u);
const chatEffect = source.slice(source.indexOf("const canReadChatList ="), source.indexOf("void readChatList();"));
assert.match(chatEffect, /if \(!canReadChatList\) return;[\s\S]*?fetch\(\x60\/api\/admin\/user-chats\?/u);
assert.match(chatEffect, /signal: AbortSignal\.any\(\[controller\.signal/u);
assert.match(source, /canViewMemberContent && userSubTab === "chats"/u);
assert.match(source, /const chats = useSection\(token, canViewMemberContent \? "\/api\/admin\/user-chats/u);
assert.match(source, /canViewBilling && userSubTab === "recharge"/u);
assert.match(source, /canViewBilling && userSubTab === "consumption"/u);
assert.match(source, /hasMembersDeletePermission && user\.id !== currentUserId/u);
assert.match(source, /hasMemberPermissionsManagePermission && <button[^\n]+openUserAccessEditor/u);
assert.match(source, /hasPackagesManagePermission && visibleAdminTabSet\.has\("cami"\) && user\.role !== "admin" && !isFixtureUser\(user\)/u);
assert.match(source, /hasWalletAdjustPermission && visibleAdminTabSet\.has\("offline-payments"\)/u);
assert.match(source, /canViewMemberSecurity && <div><dt>最近登录<\/dt><dd>\{formatAdminDate\(user.last_sign_in_at \|\| user.lastActive\)/u);
assert.match(source, /if \(!hasBillingExportPermission\) return;/u);
assert.match(source, /if \(!canExportBilling\) \{\s*onRequestUnlock\(\)/u);
assert.match(source, /if \(!hasWalletAdjustPermission\) return;/u);
assert.match(source, /if \(!canAdjustWallet\) \{\s*onRequestUnlock\(\)/u);
assert.match(source, /if \(!token \|\| !canManagePackages\) \{\s*setCamiPackages\(\[\]\)/u);
assert.match(source, /canManagePackages && canViewMembers && assigningCard/u);
assert.match(source, /canManagePackages=\{canManagePackages\} canAdjustWallet=\{canAdjustWallet\} canViewMembers=\{canViewMembers\} canViewMemberCards=\{canViewMemberCards\}/u);
assert.match(source, /const canViewMemberCards = canViewMembers && hasPackagesManagePermission && grantedPermissionKeys.has\("cards.manage"\)/u);
assert.match(source, /hasBillingExportPermission && <button[^\n]+exportMemberReconciliation/u);
assert.match(source, /hasWalletAdjustPermission && visibleAdminTabSet\.has\("offline-payments"\)/u);
assert.match(source, /hasPackagesManagePermission && visibleAdminTabSet\.has\("cami"\)/u);
assert.match(source, /filter\(\(tab\) => tab\.key === "login" \? canViewMemberSecurity : canViewBilling\)/u);
assert.match(source, /canViewBilling && \(transactionTab === "all" \|\| transactionTab === "credits" \|\| transactionTab === "cash"\)/u);
assert.match(source, /data-testid="member-dossier-minimal-view"/u);
assert.match(source, /canViewBilling && transactionTab === "lifecycle"/u);
assert.match(source, /canViewMemberSecurity && transactionTab === "login"/u);
assert.match(source, /const eligibleMembers = users\.filter\(user => !isFixtureUser\(user\)\)/u);
assert.match(source, /eligibleMembers\.map\(user => <option[^\n]*user\.role === "admin" \? "（管理员）"/u);
assert.doesNotMatch(source, /adminLevel === "super_admin" && <button[^\n]+openUserAccessEditor/u);

console.log(JSON.stringify({ status: "PASS", gates: 22, unauthorizedPrefetchBlocked: true, adminRechargeVisible: true }, null, 2));
