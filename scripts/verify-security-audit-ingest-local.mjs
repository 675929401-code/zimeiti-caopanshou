import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const version = "20261128014000";
const name = "security_event_check_service_grant";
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
const id = randomUUID();
await client.connect();
const query = (sql, params = []) => client.query(sql, params);
try {
  const db = (await query("SELECT current_database() AS db, host(inet_server_addr()) AS host, inet_server_port() AS port")).rows[0];
  assert.deepEqual(db, { db: "zimeiti_local", host: "127.0.0.1", port: 54322 });
  await query("BEGIN");
  await query("SELECT pg_advisory_xact_lock($1)", [version]);
  const ledger = (await query("SELECT hash FROM supabase_migrations.schema_migrations WHERE version::text=$1", [version])).rows[0];
  if (ledger) assert.equal(ledger.hash, hash);
  else await query(migration);
  const acl = (await query(`SELECT
    has_function_privilege('anon','public.security_reliability_text_is_safe(text)','EXECUTE') AS anonymous,
    has_function_privilege('authenticated','public.security_reliability_text_is_safe(text)','EXECUTE') AS member,
    has_function_privilege('service_role','public.security_reliability_text_is_safe(text)','EXECUTE') AS service`)).rows[0];
  assert.deepEqual(acl, { anonymous: false, member: false, service: true });

  await query("SAVEPOINT audit_fixture");
  await query("SET LOCAL ROLE service_role");
  const inserted = await query(`INSERT INTO public.security_events(id,event_type,risk_level,path,method,blocked,source,details)
    VALUES($1,'sql_injection','medium','/api/local-security-check','POST',false,'user_client','audit fixture')
    RETURNING id,blocked`, [id]);
  assert.deepEqual(inserted.rows, [{ id, blocked: false }]);
  await query("ROLLBACK TO SAVEPOINT audit_fixture");
  assert.equal((await query("SELECT id FROM public.security_events WHERE id=$1", [id])).rowCount, 0);
  if (!ledger && apply) {
    await query("INSERT INTO supabase_migrations.schema_migrations(version,name,statements,hash,applied_by,applied_at) VALUES($1,$2,$3,$4,$5,now())",
      [version, name, [filename], hash, "codex-local-security-audit"]);
    await query("COMMIT");
  } else await query("ROLLBACK");
  console.log(JSON.stringify({ status: "PASS", version, appliedLocally: Boolean(ledger) || apply, acl, fixtureRolledBack: true }, null, 2));
} catch (error) {
  await query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
