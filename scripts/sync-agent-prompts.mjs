#!/usr/bin/env node
/**
 * 智能体提示词本地 ⇄ 云端同步。
 *
 * 只同步「提示词与生成行为」字段，不同步权限、分类、计费、密钥等：
 *   system_prompt, guide_message, preset_fields, output_style,
 *   enable_think_tags, deep_thinking_type, deduct_deep_think
 *
 * 方向：
 *   --mode pull   云端 → 本地（本地预览启动时自动执行，云端为准）
 *   --mode push   本地 → 云端（本地后台保存提示词后自动执行）
 *   --mode auto   按 updated_at 新者胜（手工排查用，不会在启动时自动执行）
 *
 * 默认 dry-run；--apply 才写入。凭据只从受控文件读取，不打印。
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import dotenv from "dotenv";

const OVERWRITE_FIELDS = [
  "system_prompt",
  "guide_message",
  "enable_think_tags",
  "deep_thinking_type",
  "deduct_deep_think",
];
// 能力/策略配置（分镜编排目标、生产合同、各专项策略）只增补缺失键，
// 不覆盖目标端已有值，避免一次提示词同步抹掉线上能力开关。
const MERGE_FIELDS = ["output_style", "preset_fields"];
const SYNC_FIELDS = [...OVERWRITE_FIELDS, ...MERGE_FIELDS];

const ROOT = "F:/总项目文件/Skill存储系统";
const PROJECT = `${ROOT}/01_网页开发项目/自媒体操盘手/当前版本`;
const RUNTIME_FILE = `${ROOT}/运行数据/自媒体操盘手/local-data-20260902/config/runtime.json`;

function loadCloud() {
  dotenv.config({ path: path.join(PROJECT, ".env.local"), override: false, quiet: true });
  const url = (process.env.PROMPT_SYNC_CLOUD_URL || process.env.SHARED_CONFIGURATION_SUPABASE_URL || process.env.COZE_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.PROMPT_SYNC_CLOUD_KEY || process.env.SHARED_CONFIGURATION_SERVICE_ROLE_KEY || process.env.COZE_SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("CLOUD_CONFIG_MISSING");
  if (!/^https:\/\//u.test(url)) throw new Error("CLOUD_CONFIG_REQUIRES_HTTPS");
  return { url, key };
}

function loadLocal() {
  const runtime = JSON.parse(fs.readFileSync(RUNTIME_FILE, "utf8").replace(/^\uFEFF/u, ""));
  const url = runtime.supabaseUrl || `http://127.0.0.1:${runtime.restPort}`;
  if (!url || !runtime.serviceRoleKey) throw new Error("LOCAL_CONFIG_MISSING");
  return { url: String(url).replace(/\/$/, ""), key: runtime.serviceRoleKey };
}

async function rest(conn, route, init = {}) {
  const response = await fetch(`${conn.url}/rest/v1/${route}`, {
    ...init,
    headers: {
      apikey: conn.key,
      Authorization: `Bearer ${conn.key}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (response.status >= 300) throw new Error(`REST_${response.status}_${String(text).slice(0, 120)}`);
  return body;
}

function mergeMissing(source, target) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return target ?? source;
  if (!target || typeof target !== "object" || Array.isArray(target)) return target ?? source;
  const out = { ...target };
  for (const [key, value] of Object.entries(source)) {
    if (!(key in out)) out[key] = value;
    else out[key] = mergeMissing(value, out[key]);
  }
  return out;
}

function bundleOf(row) {
  const bundle = {};
  for (const field of OVERWRITE_FIELDS) bundle[field] = row[field] ?? null;
  for (const field of MERGE_FIELDS) bundle[field] = row[field] ?? null;
  return bundle;
}

/** 目标端没有的键是否都需要补？用于判断是否需要写入。 */
function needsMerge(sourceRow, targetRow) {
  for (const field of MERGE_FIELDS) {
    const merged = mergeMissing(sourceRow[field], targetRow[field]);
    if (JSON.stringify(merged ?? null) !== JSON.stringify(targetRow[field] ?? null)) return true;
  }
  return false;
}

function sameBundle(sourceRow, targetRow) {
  for (const field of OVERWRITE_FIELDS) {
    if (JSON.stringify(sourceRow[field] ?? null) !== JSON.stringify(targetRow[field] ?? null)) return false;
  }
  return !needsMerge(sourceRow, targetRow);
}

function patchOf(sourceRow, targetRow) {
  const patch = {};
  for (const field of OVERWRITE_FIELDS) patch[field] = sourceRow[field] ?? null;
  for (const field of MERGE_FIELDS) patch[field] = mergeMissing(sourceRow[field], targetRow?.[field]);
  return patch;
}

function timeOf(row) {
  const value = row.updated_at || row.created_at || "1970-01-01T00:00:00Z";
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

async function fetchAll(conn) {
  const select = ["id", "name", ...SYNC_FIELDS, "updated_at"].join(",");
  return rest(conn, `agents?select=${select}&deleted_at=is.null&order=id.asc`);
}

async function main() {
  const args = process.argv.slice(2);
  const mode = (args.find((item) => item.startsWith("--mode="))?.split("=")[1]) || "pull";
  const apply = args.includes("--apply");
  const only = args.find((item) => item.startsWith("--agent="))?.split("=")[1];
  if (!["pull", "push", "auto"].includes(mode)) throw new Error("MODE_INVALID");

  const cloud = loadCloud();
  const local = loadLocal();
  const [cloudRows, localRows] = await Promise.all([fetchAll(cloud), fetchAll(local)]);
  const localById = new Map(localRows.map((row) => [row.id, row]));
  const cloudById = new Map(cloudRows.map((row) => [row.id, row]));

  const plan = [];
  const ids = new Set([...localById.keys(), ...cloudById.keys()]);
  for (const id of ids) {
    if (only && id !== only) continue;
    const l = localById.get(id);
    const c = cloudById.get(id);
    if (mode === "pull") {
      // pull 的方向语义就是「云端为准」：启动时无条件把云端最新提示词带到本地。
      if (!c) continue;
      if (!l) { plan.push({ id, name: c.name, action: "skip-missing-local" }); continue; }
      if (!needsMerge(c, l) && sameBundle(c, l)) continue;
      plan.push({ id, name: c.name, action: "pull", localAt: l?.updated_at, cloudAt: c.updated_at });
    } else if (mode === "push") {
      // push 的方向语义就是「本地保存即发布」：不因云端时间戳更旧而跳过。
      if (!l) continue;
      if (!c) { plan.push({ id, name: l.name, action: "skip-missing-cloud" }); continue; }
      if (!needsMerge(l, c) && sameBundle(l, c)) continue;
      plan.push({ id, name: l.name, action: "push", localAt: l.updated_at, cloudAt: c?.updated_at });
    } else {
      if (!l || !c) continue;
      if (sameBundle(l, c)) continue;
      const newer = timeOf(l) > timeOf(c) ? "push" : "pull";
      plan.push({ id, name: l.name, action: newer, localAt: l.updated_at, cloudAt: c.updated_at });
    }
  }

  const changes = plan.filter((item) => item.action === "pull" || item.action === "push");
  if (!apply) {
    console.log(JSON.stringify({ ok: true, mode, apply: false, cloudRows: cloudRows.length, localRows: localRows.length, changes, skipped: plan.filter((item) => !["pull", "push"].includes(item.action)) }, null, 2));
    return;
  }
  const written = [];
  for (const item of changes) {
    const source = item.action === "pull" ? cloudById.get(item.id) : localById.get(item.id);
    const target = item.action === "pull" ? local : cloud;
    const patch = patchOf(source, item.action === "pull" ? localById.get(item.id) : cloudById.get(item.id));
    await rest(target, `agents?id=eq.${encodeURIComponent(item.id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(patch),
    });
    written.push({ id: item.id, name: item.name, action: item.action });
  }
  console.log(JSON.stringify({ ok: true, mode, apply: true, cloudRows: cloudRows.length, localRows: localRows.length, written }, null, 2));
}

main().catch((error) => {
  console.error(`PROMPT_SYNC_FAILED ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
