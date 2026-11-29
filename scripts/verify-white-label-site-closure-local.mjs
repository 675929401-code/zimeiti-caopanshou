import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const migrationId = "20261128010000";
const migrationName = "white_label_public_site_closure";
const migrationFile = migrationId + "_" + migrationName + ".sql";
const migration = await readFile(path.join(import.meta.dirname, "..", "supabase", "migrations", migrationFile), "utf8");
const runtime = JSON.parse((await readFile("F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/local-data-20260902/config/runtime.json", "utf8")).replace(/^\uFEFF/u, ""));
assert.equal(runtime.localOnly, true);
assert.equal(runtime.ownerConnection.host, "127.0.0.1");
assert.equal(Number(runtime.ownerConnection.port), 54322);
assert.equal(runtime.ownerConnection.database, "zimeiti_local");

const client = new pg.Client({
  host: "127.0.0.1", port: 54322, database: "zimeiti_local", user: "postgres",
  password: String(runtime.postgresPassword), connectionTimeoutMillis: 5000, query_timeout: 40000,
});
const digest = (data) => createHash("sha256").update(data).digest("hex");
const receipt = randomUUID();
const key = (step) => "wl-closure-" + step + "-" + receipt;
const actor = "acceptance-" + receipt;
const hostname = (prefix) => prefix + "-" + receipt + ".example.cn";
const apply = process.argv.includes("--apply-local");
const checks = [];

await client.connect();
const call = async (name, args) => (await client.query(
  "SELECT public." + name + "(" + args.map((_, index) => "$" + (index + 1)).join(",") + ") AS result", args,
)).rows[0].result;
const read = (host) => call("read_published_white_label_site", [host]);
const admin = () => call("read_white_label_site_admin_state", []);
const count = async () => (await client.query("SELECT count(*)::int AS n FROM public.white_label_profiles")).rows[0].n;
const save = (draft, step) => call("save_white_label_site_draft", [draft, actor, key(step)]);
const verify = (id, revision, passed, step) => call("record_white_label_site_verification", [
  id, revision, passed, digest("observed"), digest("evidence"), "local-transaction", passed ? "" : "DNS_TEST_FAILURE", actor, key(step),
]);
const assertCheck = (label, result) => { assert.ok(result, label); checks.push(label); };

const baseDraft = (host, name) => ({
  profileId: null, expectedRevision: 0, brandName: name, brandShortName: "", brandSlogan: "测试标语", brandDescription: "测试说明",
  contact: { name: "客服", wechat: "brand-check", phone: "", email: "" }, assetIds: {},
  appearance: { companyName: name + "公司", publicName: "工作室署名", welcomeMessage: "来自品牌站", primary: "#18404A", accent: "#785839", font: "editorial", layout: "compact" },
  domain: { requestedHostname: host, asciiHostname: host, unicodeHostname: host, expectedTxtName: "_zimeiti-domain-verification." + host },
  tokenHash: digest(host),
});

try {
  const id = (await client.query("SELECT current_database() AS db,host(inet_server_addr()) AS host,inet_server_port() AS port")).rows[0];
  assert.deepEqual(id, { db: "zimeiti_local", host: "127.0.0.1", port: 54322 });
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock($1)", [20261128010000]);
  const original = await count();
  const previous = (await client.query("SELECT hash FROM supabase_migrations.schema_migrations WHERE version::text=$1", [migrationId])).rows[0];
  if (previous) assert.equal(previous.hash, digest(migration), "schema ledger identity");
  else await client.query(migration);
  assertCheck("exact local database and versioned migration", (await admin()).schemaVersion === 3);
  const acl = await client.query("SELECT has_function_privilege('anon','public.read_white_label_site_admin_state()','EXECUTE') AS exposed, has_function_privilege('authenticated','public.set_white_label_site_access(uuid,integer,boolean,text,text)','EXECUTE') AS writable");
  assertCheck("anonymous and member database roles cannot operate the control plane", !acl.rows[0].exposed && !acl.rows[0].writable);
  await client.query("SAVEPOINT wl_fixtures");

  const a = baseDraft(hostname("a"), "客户 A");
  const b = baseDraft(hostname("b"), "客户 B");
  const first = await save(a, "create-a");
  const other = await save(b, "create-b");
  assertCheck("draft absent from both public hosts", await read(a.domain.asciiHostname) === null && await read(b.domain.asciiHostname) === null);
  const readback = (await admin()).profiles.find(row => row.profileId === first.profileId);
  assert.deepEqual(readback.appearance, a.appearance);
  assertCheck("DIY draft persisted with company, signature, font and colors", readback.hasPendingDraft);

  const asset = await call("register_white_label_asset_atomic", [
    first.profileId, first.revision, "logo_square", "local", "white-label/" + first.profileId + "/fixture.png",
    digest("brand-png"), "image/png", 9, 20, 20, actor, key("asset-a"),
  ]);
  const assetId = asset.assetId || asset.id;
  assert.ok(assetId);
  assertCheck("unselected upload unavailable as saved draft", (await client.query("SELECT * FROM public.read_white_label_draft_asset($1,$2)", [first.profileId, assetId])).rowCount === 0);
  const savedA = await save({ ...a, profileId: first.profileId, expectedRevision: first.revision, assetIds: { logo_square: assetId } }, "link-asset-a");
  assertCheck("saved draft asset bound to selected customer", (await client.query("SELECT * FROM public.read_white_label_draft_asset($1,$2)", [first.profileId, assetId])).rowCount === 1);
  assertCheck("another profile cannot read draft asset", (await client.query("SELECT * FROM public.read_white_label_draft_asset($1,$2)", [other.profileId, assetId])).rowCount === 0);

  const verifiedA = await verify(first.profileId, savedA.revision, true, "verify-a");
  const verifiedB = await verify(other.profileId, other.revision, true, "verify-b");
  const releaseA = await call("publish_white_label_draft_atomic", [first.profileId, verifiedA.revision, actor, key("publish-a")]);
  const releaseB = await call("publish_white_label_draft_atomic", [other.profileId, verifiedB.revision, actor, key("publish-b")]);
  const publicA = await read(a.domain.asciiHostname);
  const publicB = await read(b.domain.asciiHostname);
  assert.equal(publicA.revisionId, releaseA.publishedReleaseId);
  assert.equal(publicB.revisionId, releaseB.publishedReleaseId);
  assert.deepEqual(publicA.appearance, a.appearance);
  assert.deepEqual(publicB.appearance, b.appearance);
  assertCheck("published brand and appearance are isolated across hosts", publicA.snapshot.name !== publicB.snapshot.name);
  assertCheck("another host cannot read a customer logo", (await client.query(
    "SELECT * FROM public.read_published_white_label_asset($1,$2,$3)", [b.domain.asciiHostname, releaseB.publishedReleaseId, assetId],
  )).rowCount === 0);

  const changed = await save({ ...a, profileId: first.profileId, expectedRevision: releaseA.revision,
    appearance: { ...a.appearance, companyName: "尚未发布的公司" }, assetIds: { logo_square: assetId },
  }, "edit-after-publish");
  assertCheck("draft edits cannot change released appearance", (await read(a.domain.asciiHostname)).appearance.companyName === a.appearance.companyName);
  const checked = { hostname: a.domain.asciiHostname, publishedReleaseId: releaseA.publishedReleaseId,
    checkedAt: "2026-11-28T00:00:00Z", ownership: "passed", routing: "failed", https: "pending",
    certificateExpiresAt: null, code: "DNS_ROUTE_MISMATCH",
  };
  await call("record_white_label_access_check", [first.profileId, changed.revision, JSON.stringify(checked)]);
  assert.deepEqual((await admin()).profiles.find(row => row.profileId === first.profileId).accessCheck, checked);
  const paused = await call("set_white_label_site_access", [first.profileId, changed.revision, true, actor, key("pause-a")]);
  assertCheck("pause revokes access without deleting release", await read(a.domain.asciiHostname) === null && (await read(b.domain.asciiHostname)).revisionId === publicB.revisionId);
  const pausedDomainCheck = await verify(first.profileId, paused.revision, true, "verify-paused-a");
  assertCheck("domain recheck cannot reopen a paused site", await read(a.domain.asciiHostname) === null);
  const resumed = await call("set_white_label_site_access", [first.profileId, pausedDomainCheck.revision, false, actor, key("resume-a")]);
  assertCheck("resume restores same release and discards stale access check",
    (await read(a.domain.asciiHostname)).revisionId === publicA.revisionId &&
    (await admin()).profiles.find(row => row.profileId === first.profileId).accessCheck === null);
  const failed = await verify(first.profileId, resumed.revision, false, "lost-dns");
  assertCheck("lost ownership fails closed", await read(a.domain.asciiHostname) === null);
  await verify(first.profileId, failed.revision, true, "verified-again");
  assertCheck("successful recheck restores previous published site", (await read(a.domain.asciiHostname)).revisionId === publicA.revisionId);

  await client.query("ROLLBACK TO SAVEPOINT wl_fixtures");
  assertCheck("temporary customer records rolled back", await count() === original);
  if (!previous && apply) {
    await client.query("INSERT INTO supabase_migrations.schema_migrations(version,name,statements,hash,applied_by,applied_at) VALUES($1,$2,$3,$4,$5,now())",
      [migrationId, migrationName, [migrationFile], digest(migration), "codex-local-white-label-closure"]);
    await client.query("COMMIT");
  } else {
    await client.query("ROLLBACK");
  }
  console.log(JSON.stringify({ status: "PASS", schema: migrationId, appliedLocally: Boolean(previous) || apply, checks }, null, 2));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
