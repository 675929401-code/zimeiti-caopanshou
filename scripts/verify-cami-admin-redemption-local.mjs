// Local-only regression. Both candidate DDL and all business fixtures roll back.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

const runtime = JSON.parse(readFileSync(process.env.LOCAL_ACCEPTANCE_RUNTIME_PATH ||
  "../../../运行数据/自媒体操盘手/local-data-20260902/config/runtime.json", "utf8").replace(/^\uFEFF/u, ""));
const config = runtime.ownerConnection;
assert(runtime.localOnly && config.host === "127.0.0.1" && Number(config.port) === 54322 && config.database === "zimeiti_local");
const db = new pg.Client({ ...config, application_name: "verify-cami-self-rollback", query_timeout: 15000 });
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const batch = "self-" + randomUUID();
const [admin, formal, vip, disabled, fresh] = Array.from({ length: 5 }, () => randomUUID());
const balance = id => one(`select role, member_status, member_expires_at, credits::float8 as credits, cash_balance::float8 as cash,
  public.read_member_permission_snapshot(id) as permissions from public.users where id=$1`, [id]);
const card = async (profile = null, credits = 7.842, cash = 1.05) => {
  const code = randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase();
  if (profile) return one(`insert into public.cami_codes (code, batch_id, created_by, plan_name, card_kind, credits,
      cash_balance, duration_days, profile_key, profile_version, allowed_categories, feature_navigation_keys)
    select $1,$2,$3,name,'membership',credits,cash_amount,duration_days,profile_key,version,
      public.normalize_member_agent_keys(agent_navigation_keys),public.normalize_member_feature_keys(feature_navigation_keys)
    from public.member_permission_profiles where profile_key=$4 and is_active and is_selectable
    order by version desc limit 1 returning id,code,credits::float8 as credits,cash_balance::float8 as cash`,
  [code, batch, admin, profile]);
  return one(`insert into public.cami_codes (code,batch_id,created_by,plan_name,card_kind,credits,cash_balance,duration_days,feature_navigation_keys)
    values($1,$2,$3,'钱包充值卡','recharge',$4,$5,0,'[]') returning id,code`, [code, batch, admin, credits, cash]);
};
const redeem = async (user, item, key = user === admin ? "cami-admin:" + item.id : randomUUID()) =>
  (await one("select public.redeem_cami_membership_atomic($1,$2,$3) as result", [user, item.code, key])).result;

await db.connect();
try {
  await db.query("BEGIN");
  assert.equal((await one("select current_database()='zimeiti_local' and inet_server_addr()='127.0.0.1' and inet_server_port()=54322 as ok")).ok, true);
  if (process.argv.includes("--candidate")) {
    const source = readFileSync("supabase/migrations/20261231143000_cami_admin_self_redemption.sql", "utf8");
    const ddl = /^BEGIN;([\s\S]+)COMMIT;\s*$/u.exec(source)?.[1];
    assert(ddl);
    await db.query(ddl);
  }
  const grants = await one(`select has_function_privilege('authenticated',oid,'EXECUTE') or has_function_privilege('anon',oid,'EXECUTE') as exposed,
    has_function_privilege('service_role',oid,'EXECUTE') and prosecdef as server
    from pg_proc where oid='public.redeem_cami_membership_atomic(text,text,text)'::regprocedure`);
  assert.deepEqual(grants, { exposed: false, server: true });
  for (const id of [admin, formal, vip, disabled, fresh]) {
    await db.query(`insert into public.users (id,username,password_hash,display_name,role,credits,cash_balance,is_active,status,member_status,allowed_categories)
      values($1,$2,'no-login','card test',$3,0,0,$4,'active',$5,'[]')`,
    [id, "ct" + id.slice(0, 16), [admin, fresh].includes(id) ? "admin" : "student", id !== disabled, id === admin ? "active" : "inactive"]);
  }
  const initialized = await one(`select public.set_member_permissions_atomic($1,$1,public.normalize_member_feature_keys(feature_navigation_keys),
    public.normalize_member_agent_keys(agent_navigation_keys),coalesce((select revision from member_permission_assignments where user_id=$1),0),
    $2,'test admin grants',null,null) as result from member_permission_profiles where profile_key='super_vip' and is_active and is_selectable limit 1`,
  [admin, randomUUID()]);
  assert.equal(initialized.result.success, true);
  const adminBefore = await balance(admin);
  for (const [id, profile] of [[admin,"formal_member"], [formal,"formal_member"], [vip,"super_vip"], [fresh,"super_vip"]]) {
    const activation = await card(profile);
    const result = await redeem(id, activation);
    assert.equal(result.success, true, result.code);
    const before = await balance(id);
    assert.equal(before.member_status, "active");
    assert.equal(before.cash, activation.cash);
    assert.equal(before.credits, activation.credits);
    assert.equal(before.role, [admin, fresh].includes(id) ? "admin" : "student");
    assert.equal(before.permissions.integrity_valid, true);
    if (id === admin) {
      assert.deepEqual(before.permissions, adminBefore.permissions);
      assert.equal(before.member_expires_at, null);
      assert.equal((await one("select count(*)::int as n from member_activation_events where user_id=$1 and activation_reference=$2", [admin, activation.id])).n, 1);
    }
    assert.equal((await redeem(id, activation, randomUUID())).already_redeemed, true);
    assert.equal((await redeem(id === formal ? vip : formal, activation)).code, "CAMI_REDEEM_CARD_USED");
    if (id === formal || id === vip) assert.equal((await redeem(id, await card(profile))).code, "CAMI_REDEEM_MEMBER_ALREADY_ACTIVATED");
    const wallet = await card();
    const reference = id === admin ? "cami-admin:" + wallet.id : "cami-profile:" + randomUUID();
    const credited = await redeem(id, wallet, reference);
    assert.equal(credited.card_kind, "recharge", credited.code);
    assert.equal((await redeem(id, wallet)).already_redeemed, true);
    assert.equal((await redeem(id, wallet, randomUUID())).already_redeemed, true);
    assert.deepEqual(await balance(id), { ...before, cash: before.cash + 1.05, credits: Number((before.credits + 7.842).toFixed(6)) });
    const evidence = await one(`select
      (select count(*)::int from wallet_operations where user_id=$1 and metadata->>'card_id'=$2) as ops,
      (select count(*)::int from user_notifications where user_id=$1::uuid and metadata->>'card_id'=$2 and content like '%7.842%') as notices,
      (select count(*)::int from member_package_assignments where user_id=$1 and profile_key=$3) as assignments`, [id, wallet.id, profile]);
    assert.deepEqual(evidence, { ops: 2, notices: 1, assignments: 1 });
    const matching = await one(`select count(*)::int as n from cami_codes c join user_notifications n
      on n.id=c.redemption_notification_id where c.used_by=$1 and c.is_used and c.card_kind='recharge'
      and c.redemption_request_key=$2 and n.user_id=$1::uuid and n.type='wallet_recharge'
      and n.metadata->>'source'='cami_recharge' and not n.is_read`, [id, reference]);
    assert.equal(matching.n, 1, "one original unread receipt remains identifiable after replay");
    console.log("PASS", before.role, profile, "activation, shared wallet, replay, ownership, receipt");
  }
  const protectedState = await balance(admin);
  const locked = await card("formal_member");
  await db.query("update cami_codes set assigned_to=$1 where id=$2", [formal, locked.id]);
  assert.equal((await redeem(admin, locked)).code, "CAMI_REDEEM_NOT_ASSIGNED_TO_USER");
  const expired = await card();
  await db.query("update cami_codes set expires_at=now()-interval '1 minute' where id=$1", [expired.id]);
  assert.equal((await redeem(admin, expired)).code, "CAMI_REDEEM_CARD_EXPIRED");
  const altered = await card("formal_member");
  await db.query("update cami_codes set credits=credits+1 where id=$1", [altered.id]);
  assert.equal((await redeem(admin, altered)).code, "CAMI_REDEEM_PROFILE_SNAPSHOT_MISMATCH");
  const other = await card();
  assert.equal((await redeem(disabled, other)).code, "CAMI_REDEEM_USER_INVALID");
  assert.equal((await redeem(formal, other, "cami-admin:" + other.id)).code, "CAMI_REDEEM_KEY_INVALID");
  assert.equal((await redeem(admin, other, "cami-admin:" + expired.id)).code, "CAMI_REDEEM_KEY_INVALID");
  assert.deepEqual(await balance(admin), protectedState);
  for (const [points,cash] of [[0,0.05],[1,0]]) assert.equal((await redeem(admin, await card(null,points,cash))).success, true);
  assert.equal((await one(`select count(*)::int as n from cami_codes where batch_id=$1 and is_used and id=any($2::uuid[])`,
    [batch,[locked.id,expired.id,altered.id,other.id]])).n, 0);
  console.log("PASS bound, expired, tampered, disabled, ID mismatch, wallet-only and grants");
} finally {
  await db.query("ROLLBACK");
  assert.equal((await one("select count(*)::int as n from cami_codes where batch_id=$1", [batch])).n, 0);
  await db.end();
  console.log("ROLLBACK verified");
}
