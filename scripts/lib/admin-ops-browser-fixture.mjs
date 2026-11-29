import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

export async function runAdminPatrolBrowserFixture() {
  const root = new URL("../../", import.meta.url);
  const [admin, boot] = await Promise.all([
    readFile(new URL("src/app/admin/page.tsx", root), "utf8"),
    readFile(new URL("src/instrumentation.ts", root), "utf8"),
  ]);
  assert.doesNotMatch(admin, /OpsPatrolPanel|admin-ops-patrol-surface/);
  assert.doesNotMatch(boot, /ensureOpsPatrolScheduler/);
  for (const file of ["src/app/api/admin/ops/patrol/route.ts", "src/app/api/admin/ops/storage/route.ts"]) {
    await assert.rejects(access(new URL(file, root)), {code: "ENOENT"});
  }
  console.log("PASS — retired patrol routes, navigation and scheduler absent from source");
}
