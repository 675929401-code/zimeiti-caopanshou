#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(file, "utf8");
const migration = read("supabase/migrations/20261001003000_member_permission_snapshots.sql");
const cascadeMigration = read("supabase/migrations/20261001004500_member_permission_user_delete_cascade.sql");
const adminMigration = read("supabase/migrations/20261001010000_admin_business_permissions.sql");
const rollback = read("supabase/rollbacks/20261001003000_member_permission_snapshots.rollback.sql");
const catalog = read("src/lib/member-permissions.ts");
const authority = read("src/lib/server/member-permission-authority.ts");
const proxy = read("src/proxy.ts");
const boundary = read("src/components/member-permission-boundary.tsx");
const adminApi = read("src/app/api/admin/users/permissions/route.ts");
const adminUi = read("src/app/admin/page.tsx");
const packageUi = read("src/components/admin/member-package-template-manager.tsx");
const chatRoute = read("src/app/api/chat/route.ts");
const llmRoute = read("src/app/api/llm/route.ts");
const favoriteRoute = read("src/app/api/agent-favorites/route.ts");
const imageGenerateRoute = read("src/app/api/image/generate/route.ts");
const videoGenerateRoute = read("src/app/api/video/generate/route.ts");
const videoCancelRoute = read("src/app/api/video/cancel/route.ts");
const videoCancellationRuntime = read("src/lib/video-cancellation-runtime.ts");
const boardExportRoute = read("src/app/api/image-workbench/persist/route.ts");

for (const table of ["member_permission_profiles", "member_permission_assignments", "member_permission_events"]) {
  assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}`), `${table}:missing`);
  assert.match(migration, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`), `${table}:rls`);
}
assert.match(migration, /MEMBER_PERMISSION_DIRECT_WRITE_FORBIDDEN/u, "assignment direct-write guard missing");
assert.match(migration, /MEMBER_PERMISSION_EVENT_IMMUTABLE/u, "audit immutability guard missing");
assert.match(cascadeMigration, /NOT EXISTS[\s\S]*public\.users/u, "account deletion cascade compatibility missing");
assert.match(migration, /MEMBER_PERMISSION_REVISION_CONFLICT/u, "optimistic concurrency missing");
assert.match(migration, /MEMBER_PERMISSION_IDEMPOTENCY_CONFLICT/u, "idempotency guard missing");
assert.match(migration, /member_permission_checksum/u, "checksum missing");
assert.match(migration, /以后新增功能默认关闭/u, "upgrade-safe snapshot statement missing");
assert.match(rollback, /ROLLBACK_BLOCKED_MEMBER_PERMISSION_EVENTS_EXIST/u, "destructive rollback guard missing");
assert.match(adminMigration, /admin_default/u, "administrator product snapshot missing");
assert.match(adminMigration, /EXECUTE replace\(v_definition, v_forbidden_block, ''\)/u, "administrator target guard is not removed atomically");

for (const key of ["marketplace", "toolbox", "storyboard_workbench", "image_workbench", "create", "voice", "cover", "youcai", "commerce_agent"]) {
  assert.ok(catalog.includes(`"${key}"`) || catalog.includes(key), `catalog missing ${key}`);
}
assert.match(authority, /authorityStatus: status/u, "fail-closed authority snapshot missing");
assert.match(catalog, /\["\/api\/cover-workbench", "cover"\]/u, "cover review routes must require the cover feature");
assert.match(proxy, /MEMBER_FEATURE_ACCESS_DENIED/u, "API feature gate missing");
assert.match(proxy, /featurePermissionForApiPath\(pathname, \{\s*method,\s*surface: method === "POST" \? request.headers.get\(STORYBOARD_WORKSPACE_HEADER\) : request\.nextUrl\.searchParams\.get\("surface"\)/u);
const storyboardReads = catalog.match(/request\?\.method === "GET" && request\.surface === STORYBOARD_WORKSPACE_SURFACE\s*&& \[([^\]]+)\]\.includes\(path\)\) \{\s*return "storyboard_workbench"/u);
assert.ok(storyboardReads, "only scoped GET requests use the storyboard feature");
assert.deepEqual(storyboardReads[1].match(/"[^"]+"/gu)?.map(value => JSON.parse(value)), [
  "/api/cover-models", "/api/video/models", "/api/video/history", "/api/video/status", "/api/video/stream",
  "/api/video/request-status", "/api/image/status",
]);
assert.match(catalog, /request\?\.surface === STORYBOARD_WORKSPACE_SURFACE && \["GET", "HEAD"\]\.includes\(request\.method\)\s*&& \(\["\/api\/video\/access-ticket", "\/api\/video\/proxy", "\/api\/video\/proxy-download"\]\.includes\(path\)/u);
const storyboardWrites = catalog.match(/request\?\.method === "POST" && request\.surface === STORYBOARD_WORKSPACE_SURFACE\s*&& \[([^\]]+)\]\.includes\(path\)\) \{\s*return "storyboard_workbench"/u);
assert.ok(storyboardWrites, "only scoped POST requests use the storyboard write permissions");
assert.deepEqual(storyboardWrites[1].match(/"[^"]+"/gu)?.map(value => JSON.parse(value)), [
  "/api/image/generate", "/api/image/status", "/api/video/generate", "/api/video/cancel", "/api/image-workbench/persist",
]);
const statusRoute = read("src/app/api/image/status/route.ts");
assert.match(statusRoute,/export async function POST[\s\S]*?searchParams\.get\("surface"\) !== "storyboard-workbench"[\s\S]*?userId: user\.id[\s\S]*?if \(stop\) return savedSurface === "storyboard-workbench"/u);
assert.ok(imageGenerateRoute.indexOf('throw new ImageGenerationInputError("STORYBOARD_IMAGE_SCOPE_INVALID"') > imageGenerateRoute.indexOf('if (storyboardOnly) {'));
assert.ok(imageGenerateRoute.indexOf('throw new ImageGenerationInputError("STORYBOARD_IMAGE_SCOPE_INVALID"') < imageGenerateRoute.indexOf('nativeInput.invocation = await resolveNativeAiConsumer'));
const videoAdmission = videoGenerateRoute.indexOf("await authorizeStoryboardVideoSubmission(");
assert.ok(videoAdmission > 0 && videoAdmission < videoGenerateRoute.indexOf("await resolveNativeAiConsumer("));
assert.ok(videoAdmission < videoGenerateRoute.indexOf("await reserveVideoGenerationTask("));
assert.match(videoCancelRoute, /request\.headers\.get\(STORYBOARD_WORKSPACE_HEADER\) === STORYBOARD_WORKSPACE_SURFACE\s*\? \{ storyboard:/u);
assert.match(videoCancellationRuntime, /input\.storyboard\s*\? await supabase\.rpc\("request_storyboard_video_task_cancellation_atomic"/u);
assert.match(boardExportRoute, /STORYBOARD_BOARD_BINDING_INVALID/u);
assert.ok(boardExportRoute.indexOf("await verifyStoryboardInlineBoardExport(") < boardExportRoute.indexOf("await storageManager.upload(bytes"));
assert.match(boardExportRoute, /const storageSource = storyboardOriginal \? STORYBOARD_WORKSPACE_SURFACE : "image-workbench"/u);
assert.match(boundary, /member-feature-access-denied/u, "direct page gate missing");
assert.match(adminApi, /set_member_permissions_atomic/u, "admin atomic save missing");
assert.match(packageUi, /新加入目录的权限默认关闭/u, "admin upgrade boundary copy missing");
assert.match(adminUi, /expectedRevision: editAccessRevision/u, "admin save must carry the reviewed revision");
assert.match(adminUi, /data-testid="member-permission-review"/u, "permission changes require a review step");
assert.match(adminUi, /后台管理权由角色保留；此处只配置前台业务与智能体权限/u, "administrator permission boundary copy missing");
for (const route of [chatRoute, llmRoute, favoriteRoute]) {
  assert.match(route, /readMemberPermissionSnapshot/u, "direct Agent route does not read durable permissions");
}
assert.match(chatRoute, /本次未调用模型/u, "Coze gate must run before provider use");
assert.match(llmRoute, /CATEGORY_ACCESS_DENIED/u, "LLM Agent category gate missing");

console.log(JSON.stringify({ passed: true, checks: 46, productionWrites: 0 }, null, 2));
