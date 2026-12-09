#!/usr/bin/env node
/**
 * 用户偏好存储就绪检查 + 专用表自动迁移。
 *
 * - 若提供了 DEPLOY_DATABASE_URL（受控环境注入），幂等执行
 *   supabase/migrations/20261208223000_user_preferences.sql，并在成功后提示
 *   PostgREST 重载 schema。
 * - 否则只做只读检查：REST 探测专用表是否存在，输出当前存储后端与行数。
 *
 * 不打印任何凭据；没有数据库连接时以只读方式成功退出，不阻塞部署。
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import dotenv from "dotenv";
import pg from "pg";

const MIGRATION = "supabase/migrations/20261208223000_user_preferences.sql";

function loadEnv() {
  for (const file of [
    path.resolve("F:/总项目文件/Skill存储系统/01_网页开发项目/自媒体操盘手/当前版本/.env.local"),
    path.resolve(".env.local"),
  ]) {
    if (fs.existsSync(file)) dotenv.config({ path: file, override: false });
  }
  return {
    url: (process.env.COZE_SUPABASE_URL || "").replace(/\/$/, ""),
    key: process.env.COZE_SUPABASE_SERVICE_ROLE_KEY || "",
    databaseUrl: process.env.DEPLOY_DATABASE_URL || process.env.SUPABASE_DATABASE_URL || "",
  };
}

async function rest(env, route) {
  const response = await fetch(`${env.url}/rest/v1/${route}`, {
    headers: { apikey: env.key, Authorization: `Bearer ${env.key}` },
    signal: AbortSignal.timeout(20000),
  });
  return { status: response.status, body: await response.text() };
}

async function tableReady(env, table) {
  const probe = await rest(env, `${table}?select=*&limit=1`);
  if (probe.status === 404) return false;
  if (probe.status !== 200) throw new Error(`PROBE_${table}_FAILED_${probe.status}`);
  return true;
}

async function main() {
  const env = loadEnv();
  if (!env.url || !env.key) throw new Error("SUPABASE_ENV_MISSING");
  const result = {
    dedicatedTablePresent: await tableReady(env, "user_preferences"),
    connectionStatus: await (async () => {
      const probe = await rest(env, "platform_settings?select=id&limit=1");
      return probe.status === 200 ? "ready" : `error_${probe.status}`;
    })(),
    migrationPooled: fs.existsSync(MIGRATION),
    storageBackend: null,
    appliedMigration: false,
  };

  if (env.databaseUrl) {
    const sql = fs.readFileSync(MIGRATION, "utf8");
    const client = new pg.Client({ connectionString: env.databaseUrl, application_name: "user-preferences-schema" });
    await client.connect();
    try {
      await client.query(sql);
      await client.query("NOTIFY pgrst, 'reload schema'");
      result.appliedMigration = true;
    } finally {
      await client.end();
    }
    result.dedicatedTablePresent = await tableReady(env, "user_preferences");
  }

  result.storageBackend = result.dedicatedTablePresent ? "user_preferences" : "platform_settings";
  result.status = result.connectionStatus === "ready" ? (result.dedicatedTablePresent ? "ready-dedicated" : "ready-fallback") : "degraded";
  console.log(JSON.stringify(result, null, 2));
  if (result.connectionStatus !== "ready") process.exitCode = 3;
}

main().catch((error) => {
  console.error(`USER_PREFERENCES_SCHEMA_FAILED ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
