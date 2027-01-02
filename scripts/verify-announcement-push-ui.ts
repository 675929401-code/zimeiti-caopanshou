import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();

function source(path: string) {
  return readFileSync(join(root, path), "utf8");
}

function tsxFiles(directory: string): string[] {
  const absolute = join(root, directory);
  return readdirSync(absolute).flatMap((name) => {
    const path = join(absolute, name);
    if (statSync(path).isDirectory()) return tsxFiles(relative(root, path));
    return path.endsWith(".tsx") ? [relative(root, path)] : [];
  });
}

const popup = source("src/components/announcement-popup.tsx");
const admin = source("src/components/admin/announcement-admin-panel.tsx");
const layout = source("src/app/layout.tsx");
const routeProvider = source("src/components/route-provider-boundary.tsx");
const home = source("src/app/page.tsx");
const sidebar = source("src/components/app-sidebar.tsx");
const dialog = source("src/components/ui/dialog.tsx");
const dialogTheme = source("src/app/dialog-theme.css");

assert.match(popup, /const INBOX_ENDPOINT = "\/api\/announcements\/inbox"/);
assert.match(popup, /\/api\/announcements\/\$\{encodeURIComponent\(announcement\.id\)\}\/read/);
assert.match(popup, /JSON\.stringify\(\{ revision \}\)/);
assert.match(popup, /const POLL_INTERVAL_MS = 15_000/);
assert.match(popup, /window\.setInterval\(poll, POLL_INTERVAL_MS\)/);
assert.match(popup, /document\.addEventListener\("visibilitychange"/);
assert.match(popup, /window\.addEventListener\("focus"/);
assert.match(popup, /new BroadcastChannel\(BROADCAST_CHANNEL\)/);
assert.doesNotMatch(popup, /announcement_session_dismissals|SESSION_DISMISSALS_KEY|rememberDismissed/);
assert.match(popup, /data-testid="announcement-mark-read"/);
assert.doesNotMatch(popup, /全部标为已读|markAllRead|markingAll/);
assert.doesNotMatch(popup, /announcement_delivery_state_v2|LocalDeliveryState/);
assert.match(popup, /const candidate = latestMarketplaceNotice\(items\);[\s\S]*?candidate && !isRead\(candidate\)/u);
assert.match(popup, /await markRead\(selectedAnnouncement\);\s*if \([^\n]+\) closeReader\(false\)/u);
assert.doesNotMatch(popup, /previewOnly|查看完整公告|>公告中心</u);
assert.match(popup, /role="region" aria-label="公告正文" tabIndex=\{0\}/u);
assert.match(popup, /<AnnouncementArticle/u);
const article = source("src/components/push-notification-card.tsx");
assert.match(article, /className="notice-copy">\{announcement\.content\}/u);
assert.match(admin, /<option value="login">\{MARKETPLACE_POPUP_NAME\}<\/option>/u);
assert.match(admin, /<option value="inbox">\{CORNER_NOTIFICATION_NAME\}<\/option>/u);
assert.match(admin, /data-testid="announcement-admin-reader"/u);
assert.match(source("src/lib/announcement-domain.ts"), /CORNER_NOTIFICATION_NAME = "站内信"/u);
assert.match(popup, /if \(allowAutoOpen && newlyPushed\)[\s\S]*?queueToast\(newlyPushed\)/u, "在线新增公告进入共享展示队列");
assert.match(popup, /currentAppToastOwner\(\) === "announcement"/u, "公告小窗必须持有唯一共享展示位");
assert.match(popup, /<Dialog open=\{readerOpen\}[\s\S]*?onOpenChange=\{\(open\) => \{ if \(!open\) closeReader\(\); \}\}/u, "Escape 关闭走 closeReader");
assert.match(article, /aria-label=\{receipt \? "已阅读并关闭" : "暂时关闭站内信"\}/u);

const accountCenter = source("src/components/account-notification-center.tsx");
assert.match(accountCenter, /notice-reader-body min-h-0 overflow-y-auto overscroll-contain/u, "账号长文必须在正文区内滚动");
assert.match(dialogTheme, /max-height: calc\(100dvh - 5rem\)/u, "账号和公告正文必须限制桌面端高度");
assert.match(accountCenter, /sessionStorage\.getItem\(DELIVERY_SESSION_KEY\)/u, "账号通知必须区分登录积压与在线新增");
assert.doesNotMatch(accountCenter, /sessionStorage\.setItem\([^\n]*(?:is_read|read_at)/u, "账号通知不得用会话存储伪造已读回执");
assert.match(accountCenter, /currentAppToastOwner\(\) === "account"/u, "账号小窗必须持有唯一共享展示位");

assert.match(routeProvider, /import \{ AnnouncementPopup \} from "@\/components\/announcement-popup"/);
assert.match(routeProvider, /<AnnouncementPopup \/>/);
assert.match(layout, /import "\.\/dialog-theme\.css"/);
assert.match(dialog, /<DialogPortal data-slot="dialog-portal">[\s\S]*?<DialogOverlay className=\{overlayClassName\} \/>/u, "公告和通知必须通过 Radix Portal 渲染到顶层");
assert.match(dialogTheme, /html\[data-theme="lattice"\][\s\S]*?--dialog-shell:[\s\S]*?--dialog-raised:/u, "深空晶必须有分层弹层表面");
assert.match(dialogTheme, /html\[data-theme="crystal-aurora"\][\s\S]*?--dialog-shell:[\s\S]*?--dialog-raised:/u, "黑曜霓彩必须有分层弹层表面");
const deferral = source("src/hooks/use-defer-tool-notifications.ts");
assert.match(deferral, /!phone && pathname === "\/" && state\.view === "chat"\) return true/u);
for (const surface of [popup, accountCenter]) {
  assert.match(surface, /useDeferToolNotifications\(pathname\)/u);
  assert.match(surface, /!hideCornerReminder && [^\n]*\(\s*<PushNotificationReminder/u);
}
assert.doesNotMatch(home, /AnnouncementPopup/);
assert.doesNotMatch(sidebar, /<AnnouncementPopup|import \{ AnnouncementPopup/);
assert.match(sidebar, /new Event\(accountNotificationUnread > 0 \? "open-account-notifications" : "open-announcements"\)/);
assert.match(sidebar, /new Event\("request-announcement-unread"\)/);

const popupMounts = tsxFiles("src")
  .map((path) => ({ path, contents: source(path) }))
  .filter(({ contents }) => contents.includes("<AnnouncementPopup"));
assert.deepEqual(popupMounts.map(({ path }) => path), [join("src", "components", "route-provider-boundary.tsx")]);

assert.match(admin, /\/api\/admin\/announcements\/\$\{encodeURIComponent\(announcement\.id\)\}\/delivery-status/);
assert.match(admin, /\/api\/admin\/announcements\/\$\{encodeURIComponent\(item\.id\)\}\/push/);
assert.match(admin, /JSON\.stringify\(\{ expectedRevision: deliveryStatus\.revision \}\)/);
assert.match(admin, /当前推送版本/);
assert.match(admin, /最后推送/);
assert.match(admin, /目标用户/);
assert.match(admin, /知晓率[\s\S]{0,210}deliveryStatus\.readRate/u);
assert.match(admin, /再次强推/);
assert.match(admin, /首次发布并推送/);
assert.match(admin, /<option value="all">全部有效账号<\/option>/);
assert.doesNotMatch(admin, /重复提醒间隔（小时）|最多自动展示次数|要求明确确认|所有访客与用户/);

console.log("announcement push UI verification passed");
