import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const version = "20261128013000";
const name = "prompt_guard_review_and_policy";
const filename = version + "_" + name + ".sql";
const migration = await readFile(new URL("../supabase/migrations/" + filename, import.meta.url), "utf8");
const hash = createHash("sha256").update(migration).digest("hex");
const runtime = JSON.parse((await readFile("F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/local-data-20260902/config/runtime.json", "utf8")).replace(/^\uFEFF/u, ""));
assert.equal(runtime.localOnly, true);
assert.equal(runtime.ownerConnection.host, "127.0.0.1");
assert.equal(Number(runtime.ownerConnection.port), 54322);
assert.equal(runtime.ownerConnection.database, "zimeiti_local");
const client = new pg.Client({
  host: "127.0.0.1", port: 54322, database: "zimeiti_local", user: "postgres",
  password: String(runtime.postgresPassword), connectionTimeoutMillis: 5000, query_timeout: 40000,
});
const apply = process.argv.includes("--apply-local");
await client.connect();
const query = (sql, params = []) => client.query(sql, params);
const one = async (sql, params = []) => (await query(sql, params)).rows[0];
const counts = () => one("SELECT (SELECT count(*) FROM prompt_guard_rules) AS rules, (SELECT count(*) FROM prompt_guard_logs) AS logs");
try {
  const db = await one("SELECT current_database() AS db, host(inet_server_addr()) AS host, inet_server_port() AS port");
  assert.deepEqual(db, { db: "zimeiti_local", host: "127.0.0.1", port: 54322 });
  await query("BEGIN");
  await query("SELECT pg_advisory_xact_lock($1)", [version]);
  const original = await counts();
  const ledger = await one("SELECT hash FROM supabase_migrations.schema_migrations WHERE version::text=$1", [version]);
  if (ledger) assert.equal(ledger.hash, hash);
  else await query(migration);
  assert.deepEqual(await counts(), original);
  const acl = await one(`SELECT
    has_function_privilege('anon','public.import_prompt_guard_terms(jsonb)','EXECUTE') AS anonymous,
    has_function_privilege('authenticated','public.review_prompt_guard_log(uuid,text,text,text)','EXECUTE') AS member,
    has_function_privilege('service_role','public.review_prompt_guard_log(uuid,text,text,text)','EXECUTE') AS service`);
  assert.deepEqual(acl, { anonymous: false, member: false, service: true });

  await query("SAVEPOINT guard_fixtures");
  const suffix = randomUUID();
  const term = "guard-test-" + suffix;
  const result = await one("SELECT public.import_prompt_guard_terms($1::jsonb) AS result", [JSON.stringify([term, term.toUpperCase()])]);
  assert.deepEqual(result.result, { added: 1, skipped: 1 });
  const imported = await one("SELECT decision_mode, match_mode, is_enabled FROM prompt_guard_rules WHERE keyword=$1", [term]);
  assert.deepEqual(imported, { decision_mode: "observe", match_mode: "contains", is_enabled: true });
  await query("SAVEPOINT invalid_import");
  await assert.rejects(query("SELECT public.import_prompt_guard_terms($1::jsonb)", [JSON.stringify([term + "-extra", ""])]), { code: "22023" });
  await query("ROLLBACK TO SAVEPOINT invalid_import");
  assert.equal(await one("SELECT id FROM prompt_guard_rules WHERE keyword=$1", [term + "-extra"]), undefined);

  const row = await one(`INSERT INTO public.prompt_guard_logs(user_id,agent_name,agent_source,message_preview,risk_level,reason,matched_patterns)
    VALUES('audit-regression','Guard test','llm','benign fixture','medium','test','[]'::jsonb)
    RETURNING id,decision,review_status`);
  assert.equal(row.decision, "block");
  assert.equal(row.review_status, "pending");
  const audited = await one("SELECT review_prompt_guard_log($1,'false_positive','样例用语验收','audit-actor') AS receipt", [row.id]);
  assert.equal(audited.receipt.reviewStatus, "false_positive");
  assert.deepEqual(await one("SELECT review_status,reviewed_by FROM prompt_guard_logs WHERE id=$1", [row.id]),
    { review_status: "false_positive", reviewed_by: "audit-actor" });
  await query("SAVEPOINT duplicate_review");
  await assert.rejects(query("SELECT review_prompt_guard_log($1,'confirmed','重复审核验收','second-actor')", [row.id]), { code: "40001" });
  await query("ROLLBACK TO SAVEPOINT duplicate_review");
  assert.equal((await one("SELECT reviewed_by FROM prompt_guard_logs WHERE id=$1", [row.id])).reviewed_by, "audit-actor");

  await query("ROLLBACK TO SAVEPOINT guard_fixtures");
  assert.deepEqual(await counts(), original);
  if (!ledger && apply) {
    await query("INSERT INTO supabase_migrations.schema_migrations(version,name,statements,hash,applied_by,applied_at) VALUES($1,$2,$3,$4,$5,now())",
      [version, name, [filename], hash, "codex-local-security-audit"]);
    await query("COMMIT");
  } else await query("ROLLBACK");
  console.log(JSON.stringify({ status: "PASS", version, appliedLocally: Boolean(ledger) || apply,
    checks: ["local authority", "historical rows preserved", "restricted RPC", "deduplicated observation import", "invalid batch rolls back", "review immutable", "fixtures rolled back"] }, null, 2));
} catch (error) {
  await query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
