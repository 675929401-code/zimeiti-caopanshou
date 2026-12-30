// Include scripts/with-local-customer-session.mjs after the admin launcher
// and pass --member --existing-session-only to compare both authenticated views.
// Only GET. Never change a permission, assignment, draft, order or upstream task.
import assert from "node:assert/strict";
const origin = "http://127.0.0.1:5000";
export async function main() {
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
  assert.ok(token && process.env.LOCAL_NAV_ORIGIN === origin, "Use the local admin acceptance launcher");
  const member = process.argv.includes("--member") ? process.env.R267_CUSTOMER_TOKEN : null;
  if (process.argv.includes("--member")) {
    const actor = JSON.parse(process.env.LOCAL_NAV_READONLY_CUSTOMER || "{}");
    const admin = JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY || "{}");
    assert.ok(actor.role === "student" && actor.id && actor.id !== admin.user?.id && member && member !== token);
  }
  async function get(path, tag, signed = true) {
    assert.ok(path.startsWith("/api/"));
    const response = await fetch(origin + path, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: {
        ...(signed ? { Authorization: "Bearer " + (signed === "member" ? member : token), "x-storyboard-directory": "1" } : {}),
        ...(tag ? { "If-None-Match": tag } : {}),
      },
    });
    return response;
  }
  async function checked(path, privateOnly = false, actor = true) {
    const response = await get(path, undefined, actor);
    assert.equal(response.status, 200, path);
    const tag = response.headers.get("etag");
    assert.ok(tag, "missing ETag on " + path);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    const data = await response.json();
    const again = await get(path, tag, actor);
    assert.equal(again.status, 304, path);
    assert.equal((await again.arrayBuffer()).byteLength, 0);
    if (privateOnly) {
      const anonymous = await get(path, tag, false);
      assert.ok([401, 403].includes(anonymous.status), "authentication must precede a cache hit");
    }
    if (actor === "member" && path.includes("models?")) {
      const visitor = await get(path, tag, false);
      if (visitor.status === 200) {
        const publicView = await visitor.json();
        assert.ok(Array.isArray(publicView.models));
        for (const model of publicView.models) {
          for (const key of ["publicPrice", "tokenPricing", "apiKey", "api_key", "api_endpoint", "cost_price"]) assert.equal(Object.hasOwn(model, key), false);
          for (const key of ["resolutionPrices", "referenceImageUnitPrice", "explicitlyFree"]) assert.equal(Object.hasOwn(model.capabilities, key), false);
        }
      } else assert.ok([401, 403].includes(visitor.status), "anonymous request must not reuse a priced catalog");
    }
    return data;
  }
  let allowed;
  const inspected = { visible: 0, denied: 0 };
  for (const path of ["/api/member-permissions", "/api/marketplace-navigation", "/api/marketplace-navigation?surface=rail"]) {
    await checked(path, true);
    if (member) {
      const data = await checked(path, true, "member");
      if (path === "/api/member-permissions") {
        assert.ok(Array.isArray(data.permission?.featureNavigationKeys));
        allowed = new Set(data.permission.featureNavigationKeys);
      }
    }
  }
  await checked("/api/settings/video-page");
  await checked("/api/cover-styles");
  const watch = await get("/api/square-layout?watch=1");
  assert.equal(watch.status, 200);
  const { stamp, revision } = await watch.json();
  assert.ok(stamp && Number.isSafeInteger(revision));
  const unchanged = await get("/api/square-layout?watch=1&known=" + revision + "&stamp=" + encodeURIComponent(stamp));
  assert.equal(unchanged.status, 204);
  console.log("PASS permissions, menus, appearance, cover styles and square");
  for (const [surface, path] of [
    ["storyboard-video", "/api/video/models?surface=storyboard-workbench"],
    ["video-page", "/api/video/models?surface=video-page"],
    ["storyboard-image", "/api/cover-models?surface=storyboard-workbench"],
    ["cover-studio", "/api/cover-models?surface=cover-studio"],
  ]) {
    const list = await checked(path);
    assert.ok(Array.isArray(list.models) && list.models.length > 0);
    const auditPath = "/api/admin/workspace-models?readback=" + surface;
    const response = await get(auditPath);
    assert.equal(response.status, 200, surface);
    const { models } = await response.json();
    if (member) {
      const blocked = await get(auditPath, response.headers.get("etag"), "member");
      assert.equal(blocked.status, 403, "member must not read administrative routing");
      const feature = surface === "cover-studio" ? "cover" : surface === "video-page" ? "create" : "storyboard_workbench";
      if (!allowed.has(feature)) {
        const denied = await get(path, undefined, "member");
        assert.equal(denied.status, 403, surface + " must honor membership");
        const payload = await denied.json();
        assert.equal(payload.code, "MEMBER_FEATURE_ACCESS_DENIED");
        assert.equal(payload.requiredFeature, feature);
        assert.equal(payload.models, undefined);
        inspected.denied++;
        console.log("PASS", surface, "correctly denied by member feature settings");
      } else {
        inspected.visible++;
        const ordinary = await checked(path, false, "member");
        const summary = rows => rows.map(({ id, displayName, capabilities: c }) =>
          [id, displayName, c.generationReady, c.priceReady, c.available, c.availabilityCode]);
        assert.deepEqual(summary(ordinary.models), summary(list.models), surface + " member model visibility or readiness differs");
        assert.ok(ordinary.models.every(row => !["api_key", "apiKey", "api_endpoint", "cost_price"].some(key => Object.hasOwn(row, key))));
        console.log("PASS", surface, "ordinary member readback, authorization boundary and revalidation");
      }
    }
    const denied = await get(auditPath, undefined, false);
    assert.ok([401, 403].includes(denied.status), "admin permission gate required");
    assert.equal(new Set(models.map(m => m.id)).size, list.models.length);
    assert.ok(models.every((m, index) => m.id === list.models[index]?.id && m.displayName === list.models[index].displayName), surface + " order mismatch");
    for (let index = 0; index < models.length; index++) {
      const row = models[index], caps = list.models[index].capabilities;
      assert.ok(Object.keys(row).every(key => ["id", "displayName", "variantLabel", "selectable", "unavailableReason"].includes(key)));
      if (row.selectable) assert.equal(row.unavailableReason, undefined);
      else assert.ok(typeof row.unavailableReason === "string" && row.unavailableReason.length > 0
        && !/https?:|secret:|api_key/i.test(row.unavailableReason));
      const ready = caps.available === true && caps.generationReady === true && caps.priceReady === true
        && !["DIRECTORY_UNCONFIRMED", "MODEL_NOT_LISTED", "LEGACY_ALIAS_UNAVAILABLE", "GROUP_MODEL_UNAVAILABLE"].includes(caps.availabilityCode);
      if (surface !== "storyboard-video" || !ready) assert.equal(row.selectable, ready, surface + " eligibility mismatch");
      else if (caps.requiresSourceVideo || caps.requiresLastFrame || caps.minReferenceAudios > 0 || caps.minReferenceImages > 1)
        assert.equal(row.selectable, false, "unsupported automatic input");
    }
    console.log("PASS", surface, "returned", models.length, "selectable", models.filter(m => m.selectable).length, "order matches");
  }
  if (member) {
    assert.equal(inspected.visible + inspected.denied, 4);
    if (process.argv.includes("--all-visible")) assert.equal(inspected.visible, 4, "Need a member entitled to all four surfaces");
    if (process.argv.includes("--restricted-member")) assert.ok(inspected.denied > 0, "Need a restricted member");
    console.log("PASS member coverage", JSON.stringify(inspected));
  }
}
