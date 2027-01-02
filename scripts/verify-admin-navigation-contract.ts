import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const projectRoot = process.cwd();
const adminPagePath = path.join(projectRoot, "src/app/admin/page.tsx");
const source = fs.readFileSync(adminPagePath, "utf8").replace(/\r\n/g, "\n");
const workspaceModelsPath = path.join(projectRoot, "src/components/admin/WorkspaceModelsAdminTab.tsx");
const workspaceModelsSource = fs.readFileSync(workspaceModelsPath, "utf8");

assert.match(
  source,
  /const \[activeTab, setActiveTab\] = useState<Tab>\("operating-dashboard"\);/u,
  "裸 /admin 必须在首帧默认进入运营仪表台",
);
assert.doesNotMatch(
  source,
  /usePersistedState<Tab>\("admin_activeTab"/u,
  "后台主栏目不能再由旧 sessionStorage 状态恢复",
);
assert.match(source, /const \[userSubTab, setUserSubTab\] = useState<UserSubTab>\("members"\);/u);
assert.doesNotMatch(source, /usePersistedState<UserSubTab>/u, "会员管理首屏不能恢复旧子栏目");
assert.match(source, /const validRequestedTab = isValidTab\(requestedTab\) \? requestedTab : null;/u);
assert.match(source, /const legacyVoicePrice = [\s\S]{0,370}?visibleAdminTabSet\.has\("models"\)/u, "旧声音定价链接也须检查模型栏目权限");
assert.match(source, /const candidateTab: Tab \| null = legacyVoicePrice \? "models" : legacyProject \? "workspace-models" : validRequestedTab;/u);
assert.match(
  source,
  /const nextTab = candidateTab && visibleAdminTabSet\.has\(candidateTab\)[\s\S]{0,120}?firstAllowedTab;/u,
  "URL tab 必须经过当前管理员权限过滤并回退到第一个可用栏目",
);
assert.match(source, /sessionStorage\.removeItem\("app_state_admin_activeTab"\)/u);
assert.match(source, /sessionStorage\.removeItem\("app_state_admin_userSubTab"\)/u);
assert.match(source, /if \(nextTab === "users"\) setUserSubTab\("members"\);/u);
assert.match(source, /url\.searchParams\.set\("tab", nextTab\)/u, "后台必须把无效或无权 tab 规范化到精确 URL");

const validTabsMatch = source.match(/const VALID_TABS: Tab\[\] = \[([^\]]+)\];/u);
const navigationMatch = source.match(
  /const ADMIN_PRIMARY_NAVIGATION:[\s\S]+?= \[([\s\S]+?)\n\];\n\nconst ADMIN_TABS_BY_KEY/u,
);
assert.ok(validTabsMatch && navigationMatch, "ADMIN_TAB_COLLECTIONS_NOT_FOUND");

const validTabs = [...validTabsMatch[1].matchAll(/"([^"]+)"/gu)].map((match) => match[1]);
const modules = [...navigationMatch[1].matchAll(
  /\{\s*root:\s*"([^"]+)",\s*title:\s*"([^"]+)",\s*tabs:\s*\[([^\]]*)\]\s*\}/gu,
)].map((match) => ({
  root: match[1],
  title: match[2],
  tabs: [...match[3].matchAll(/"([^"]+)"/gu)].map((tabMatch) => tabMatch[1]),
}));
const mappedTabs = modules.flatMap((module) => module.tabs);
const layoutSource = fs.readFileSync(path.join(projectRoot, "src/app/admin/admin-panel-layout.ts"), "utf8");
const layouts = [...layoutSource.matchAll(/^  "?([\w-]+)"?: "(overview|directory|ledger|settings|editor)",/gmu)];
assert.equal(layouts.length, validTabs.length);
assert.deepEqual(new Set(layouts.map(match => match[1])), new Set(validTabs), "每个栏目必须指定且只指定一种布局");
assert.match(source, /<AdminPanel tab=\{activeTab\}/u);
for (const panel of ["cami", "offline-payments", "member-revenue", "coze-import", "aiweb-import"]) {
  assert.ok(source.includes('dynamic(() => import("./' + panel + '-tab")'), panel + " 应按需加载");
}

assert.equal(validTabs.length, 27, "当前后台必须登记 27 个 tab");
assert.equal(new Set(validTabs).size, validTabs.length, "VALID_TABS 不能包含重复项");
assert.equal(modules.length, 14, "当前桌面后台必须登记 14 个一级模块");
assert.equal(new Set(modules.map((module) => module.root)).size, 14, "一级模块 root 不能重复");
assert.equal(mappedTabs.length, validTabs.length, "14 个一级模块必须完整映射所有 tab");
assert.equal(new Set(mappedTabs).size, mappedTabs.length, "一级模块之间不能重复映射 tab");
assert.ok(modules.find(module => module.root === "security")?.tabs.includes("incident-review"), "异常复盘应位于安全审计");
assert.match(source, /activeTab === "incident-review" && token && <IncidentReview\b/u);
assert.deepEqual(new Set(mappedTabs), new Set(validTabs), "一级模块映射必须与 VALID_TABS 完全一致");

const expectedModules = [
  ["operating-dashboard", "运营仪表台"],
  ["users", "会员管理"],
  ["benefit-packages", "权益与卡密"],
  ["credits", "财务与账单"],
  ["payment", "支付系统"],
  ["announcements", "公告与通知"],
  ["agents", "智能体管理"],
  ["models", "模型与服务"],
  ["workspace-models", "工作台配置"],
  ["publishing", "发布管理"],
  ["general", "品牌与界面"],
  ["white-label", "域名与贴牌"],
  ["security", "安全审计"],
  ["super-admin", "权限管理"],
] as const;
assert.deepEqual(
  modules.map(({ root, title }) => [root, title]),
  expectedModules,
  "一级导航模块名称或顺序与当前 14 模块契约不一致",
);
assert.ok(validTabs.includes("white-label"), "域名与贴牌必须是正式后台 tab");
assert.ok(!validTabs.includes("commerce"), "Commerce 不属于本轮通用管理员后台 tab");
assert.ok(!validTabs.includes("manju-workbench"), "漫剧工作台不属于本轮通用管理员后台 tab");

const headerStart = source.indexOf("<header");
const headerEnd = source.indexOf("</header>", headerStart);
assert.ok(headerStart >= 0 && headerEnd > headerStart, "ADMIN_HEADER_NOT_FOUND");
const header = source.slice(headerStart, headerEnd);
assert.doesNotMatch(header, /permissionKeys\.includes\("deployment\.execute"\)/u, "顶部不得保留无闭环的部署权限分支");
assert.doesNotMatch(header, /部署到线上/u, "全局后台操作区不得保留无实际发布闭环的部署按钮");
assert.doesNotMatch(header, /漫剧后台|openAdminTab\("manju-workbench"\)/u, "顶部不能保留独立漫剧后台入口");
assert.match(header, /flex-col gap-3 lg:flex-row/u, "顶部操作区必须支持桌面窗口收窄后的换行");

const navStart = source.indexOf('<nav aria-label="管理后台一级导航"');
const navEnd = source.indexOf("</nav>", navStart);
assert.ok(navStart >= 0 && navEnd > navStart, "ADMIN_DESKTOP_NAV_NOT_FOUND");
const nav = source.slice(navStart, navEnd);
assert.match(nav, /ADMIN_NAV_SECTIONS\.map/u);
assert.match(nav, /ADMIN_PRIMARY_NAVIGATION\.filter/u);
assert.match(nav, /module\.tabs\.filter\(\(tabKey\) => visibleAdminTabSet\.has\(tabKey\)\)/u);
assert.match(nav, /const targetTab = allowedTabs\[0\]/u, "一级模块必须指向当前管理员可见的首个 tab");
assert.match(nav, /aria-current=\{selected \? "page" : undefined\}/u);
assert.match(nav, /allowedTabs\.map\(tabKey =>/u);
assert.match(nav, /role="group" aria-label=\{module\.title\}/u);
assert.match(nav, /aria-current=\{activeTab === tabKey \? "page" : undefined\}/u);
const layout = fs.readFileSync(path.join(projectRoot, "src/app/admin/admin-layout.module.css"), "utf8");
const workspaceNav = fs.readFileSync(path.join(projectRoot, "src/app/admin/admin-workspace-project-nav.tsx"), "utf8");
for (const [, key] of (source + workspaceNav).matchAll(/(?:layoutStyles|styles)\.(\w+)/gu)) {
  assert.match(layout, new RegExp("\\." + key + "\\b"), "未定义的后台布局样式 " + key);
}
assert.match(layout, /\.sidebar \.primary\s*\{[^}]*min-height: (?:3[7-9]|[4-9]\d)px;[^}]*font-size: 15px/u);
assert.match(layout, /\.primary\[aria-current\]:not\(\[aria-expanded="true"\]\)/u);
assert.match(layout, /:focus-visible/u);
assert.doesNotMatch(workspaceModelsSource, /id: "digital-human", label: "数字人"/u, "已退役数字人不能保留工作台配置入口");
assert.match(source, /"digital-human": "video"/u, "旧数字人后台链接必须安全迁移到视频配置");

console.log(JSON.stringify({
  passed: true,
  defaultTab: "operating-dashboard",
  primaryModules: modules.length,
  mappedTabs: mappedTabs.length,
  validTabs: validTabs.length,
  whiteLabelTab: true,
  permissionAwareNavigation: true,
  excludedFromAdminSweep: ["commerce", "manju-workbench"],
  buildStarted: false,
  deploymentStarted: false,
}, null, 2));
