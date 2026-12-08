#!/usr/bin/env node
/**
 * 用户偏好备份 / 校验 / 恢复。
 *
 * 数据源：生产库 platform_settings 中以 user_preference.v1. 开头的行
 * （若专用 user_preferences 表存在，同时导出该表）。只读或幂等写入，
 * 不删除任何业务数据、不触碰其他设置。
 *
 * 用法：
 *   node scripts/backup-user-preferences.mjs export [--out DIR]
 *   node scripts/backup-user-preferences.mjs verify --file FILE
 *   node scripts/backup-user-preferences.mjs restore --file FILE [--apply]
 *
 * 凭据只从环境读取（COZE_SUPABASE_URL / COZE_SUPABASE_SERVICE_ROLE_KEY），
 * 或退回当前版本 .env.local；不打印任何密钥。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { gzipSync, gunzipSync } from "node:zlib";
import dotenv from "dotenv";

const PREFIX = "user_preference.v1.";
const RETENTION_DAYS = 30;

function loadEnv() {
  const candidates = [
    path.resolve("F:/总项目文件/Skill存储系统/01_网页开发项目/自媒体操盘手/当前版本/.env.local"),
    path.resolve(".env.local"),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) dotenv.config({ path: file, override: false });
  }
  const url = process.env.COZE_SUPABASE_URL || "";
  const key = process.env.COZE_SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("SUPABASE_ENV_MISSING");
  return { url: url.replace(/\/$/, ""), key };
}

async function rest(env, route, init = {}) {
  const response = await fetch(`${env.url}/rest/v1/${route}`, {
    ...init,
    headers: {
      apikey: env.key,
      Authorization: `Bearer ${env.key}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: response.status, body };
}

async function tableExists(env, table) {
  const probe = await rest(env, `${table}?select=*&limit=1`);
  if (probe.status === 404) return false;
  if (probe.status >= 500) throw new Error(`PROBE_${table}_FAILED_${probe.status}`);
  return true;
}

function digestOf(rows) {
  return crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

function defaultOutDir() {
  return path.resolve("F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/user-preferences-backups");
}

async function exportCommand(args) {
  const env = loadEnv();
  const outIndex = args.indexOf("--out");
  const outDir = outIndex >= 0 ? path.resolve(args[outIndex + 1]) : defaultOutDir();
  fs.mkdirSync(outDir, { recursive: true });

  const settings = await rest(env, `platform_settings?select=id,setting_key,setting_value,updated_at&setting_key=like.${encodeURIComponent(PREFIX)}*&order=setting_key.asc`);
  if (settings.status !== 200 || !Array.isArray(settings.body)) throw new Error(`EXPORT_SETTINGS_FAILED_${settings.status}`);
  const tables = { platform_settings: settings.body };
  const hasDedicated = await tableExists(env, "user_preferences");
  if (hasDedicated) {
    const dedicated = await rest(env, "user_preferences?select=*&order=user_id.asc");
    if (dedicated.status === 200 && Array.isArray(dedicated.body)) tables.user_preferences = dedicated.body;
  }

  const exportedAt = new Date().toISOString();
  const totalRows = Object.values(tables).reduce((sum, rows) => sum + rows.length, 0);
  const payload = {
    schemaVersion: 1,
    kind: "user-preferences-backup",
    exportedAt,
    sourceHost: new URL(env.url).host,
    dedicatedTablePresent: hasDedicated,
    rowCounts: Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, rows.length])),
    digest: digestOf(tables),
    tables,
  };
  const stamp = exportedAt.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const file = path.join(outDir, `user-preferences-${stamp}.json.gz`);
  const bytes = gzipSync(Buffer.from(JSON.stringify(payload), "utf8"));
  fs.writeFileSync(file, bytes);
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  fs.writeFileSync(`${file}.sha256`, `${sha256}  ${path.basename(file)}\n`);
  fs.writeFileSync(`${file}.meta.json`, JSON.stringify({
    schemaVersion: 1,
    exportedAt,
    rowCounts: payload.rowCounts,
    digest: payload.digest,
    dedicatedTablePresent: hasDedicated,
    sha256,
    bytes: bytes.length,
  }, null, 2));

  // 保留最近 30 天
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  for (const name of fs.readdirSync(outDir)) {
    if (!/^user-preferences-.*\.json\.gz$/u.test(name)) continue;
    const full = path.join(outDir, name);
    if (fs.statSync(full).mtimeMs < cutoff) {
      for (const suffix of ["", ".sha256", ".meta.json"]) fs.rmSync(full + suffix, { force: true });
    }
  }

  console.log(JSON.stringify({ ok: true, command: "export", file, sha256, bytes: bytes.length, totalRows, rowCounts: payload.rowCounts, dedicatedTablePresent: hasDedicated }, null, 2));
}

function readBackup(file) {
  const absolute = path.resolve(file);
  const bytes = fs.readFileSync(absolute);
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  let expected = null;
  if (fs.existsSync(`${absolute}.sha256`)) {
    expected = fs.readFileSync(`${absolute}.sha256`, "utf8").trim().split(/\s+/u)[0];
  }
  if (expected && expected !== sha256) throw new Error("BACKUP_SHA256_MISMATCH");
  const payload = JSON.parse(gunzipSync(bytes).toString("utf8"));
  const actual = digestOf(payload.tables);
  if (actual !== payload.digest) throw new Error("BACKUP_CONTENT_DIGEST_MISMATCH");
  return { path: absolute, sha256, payload };
}

function verifyCommand(args) {
  const fileIndex = args.indexOf("--file");
  if (fileIndex < 0) throw new Error("--file REQUIRED");
  const { path: absolute, sha256, payload } = readBackup(args[fileIndex + 1]);
  const rowCounts = Object.fromEntries(Object.entries(payload.tables).map(([name, rows]) => [name, rows.length]));
  console.log(JSON.stringify({ ok: true, command: "verify", file: absolute, sha256, exportedAt: payload.exportedAt, digest: payload.digest, rowCounts }, null, 2));
}

async function restoreCommand(args) {
  const fileIndex = args.indexOf("--file");
  if (fileIndex < 0) throw new Error("--file REQUIRED");
  const apply = args.includes("--apply");
  const env = loadEnv();
  const { path: absolute, payload } = readBackup(args[fileIndex + 1]);
  const plan = [];
  const settingsRows = payload.tables?.platform_settings || [];
  for (const row of settingsRows) {
    plan.push({ table: "platform_settings", id: row.id, setting_key: row.setting_key });
  }
  if (!apply) {
    console.log(JSON.stringify({ ok: true, command: "restore", dryRun: true, file: absolute, wouldWrite: plan.length, sample: plan.slice(0, 5) }, null, 2));
    return;
  }
  let written = 0;
  for (let index = 0; index < settingsRows.length; index += 100) {
    const chunk = settingsRows.slice(index, index + 100);
    const response = await rest(env, "platform_settings?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(chunk),
    });
    if (response.status >= 300) throw new Error(`RESTORE_FAILED_${response.status}`);
    written += chunk.length;
  }
  console.log(JSON.stringify({ ok: true, command: "restore", dryRun: false, file: absolute, written }, null, 2));
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "export") return exportCommand(args);
  if (command === "verify") return verifyCommand(args);
  if (command === "restore") return restoreCommand(args);
  throw new Error("COMMAND_REQUIRED: export|verify|restore");
}

main().catch((error) => {
  console.error(`USER_PREFERENCES_BACKUP_FAILED ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
