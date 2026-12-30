// Windows local preview only. The running .next tree stays immutable throughout compilation.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { ensureSourceVersion } from "./local-revision.mjs";
import { computeLocalBuildFingerprint, writeLocalBuildFingerprintReceipt, verifyLocalBuildFingerprintReceipt } from "./local-build-fingerprint.mjs";
import { assertNoActiveLocalLlmRequests } from "./local-build-active-llm-guard.mjs";
import { verifyChatReliabilityLock } from "./verify-chat-reliability-lock.mjs";
import { verifyExtractionFeatureLock } from "./verify-extraction-feature-lock.mjs";
import { recordOperation } from "./project-operations.mjs";
import { preparePreviewSwitch, previewProbeEnv } from "./run-start.mjs";
import { checkedDirectory, moveTree, archiveName, disposePreview, switchPreview } from "./local-preview-switch.mjs";

const root = fs.realpathSync.native(process.cwd());
assert.equal(process.platform, "win32");
assert.equal(root, fs.realpathSync.native(fileURLToPath(new URL("..", import.meta.url))));
const mode = process.argv[2];
assert.ok(["stage", "prepare", "activate"].includes(mode));
const staged = path.join(root, ".next-staged");
const live = path.join(root, ".next");
const receipt = path.join(staged, "local-source-fingerprint.v1.json");
const stamp = path.join(staged, "compile-identity.json");
const lock = path.join(root, ".codex-stage.lock");
const drain = path.join(root, ".codex-build.lock");
const read = file => fs.readFileSync(file, "utf8").trim();
const json = file => JSON.parse(read(file).replace(/^\uFEFF/u, ""));
const artifact = dist => checkedDirectory(root, path.join(dist, "standalone"));
const build = dist => {
  const buildId = read(path.join(dist, "BUILD_ID"));
  assert.ok(buildId);
  assert.equal(read(path.join(artifact(dist), ".next", "BUILD_ID")), buildId);
  const { sourceVersion } = json(path.join(artifact(dist), "public/version.json"));
  assert.ok(sourceVersion);
  return { buildId, sourceVersion };
};

function log(step, info = {}) {
  const line = JSON.stringify({ time: new Date().toISOString(), pid: process.pid, mode, step, ...info });
  console.log("[preview] " + line);
}
function acquire(file) {
  const fd = fs.openSync(file, "wx");
  try { fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })); }
  finally { fs.closeSync(fd); }
  return () => { if (json(file).pid === process.pid) fs.unlinkSync(file); };
}
function run(step, args, env = {}) {
  const start = Date.now();
  log(step + ":start");
  const result = spawnSync(process.execPath, args, {
    windowsHide: true, stdio: "inherit", cwd: root, env: { ...process.env, ...env },
  });
  log(step + ":end", { ms: Date.now() - start, code: result.status, signal: result.signal, error: result.error?.code });
  if (result.error || result.status !== 0) throw new Error(step + " failed");
}
async function compile() {
  run("public delivery inventory", ["scripts/public-delivery.mjs", "--write"]);
  if (fs.existsSync(staged)) {
    checkedDirectory(root, staged);
    assert.ok(fs.existsSync(path.join(staged, "BUILD_ID")) || fs.existsSync(path.join(staged, "diagnostics")));
    const discarded = archiveName(root, "unused-candidate");
    await moveTree(root, staged, discarded);
    await disposePreview(root, discarded);
  }
  const { sourceVersion } = ensureSourceVersion(root);
  recordOperation(root, { stage: "local-build", status: "running", sourceVersion, buildId: "", summary: "正在独立构建候选版本", nextAction: "等待隔离检查" });
  run("metadata", ["scripts/release-workflow.mjs", "refresh-metadata"]);
  run("resources", ["scripts/verify-embedded-runtime-resources.mjs"]);
  const { fingerprint } = computeLocalBuildFingerprint(root);
  const nextEnv = path.join(root, "next-env.d.ts");
  const before = fs.readFileSync(nextEnv, "utf8");
  try {
    run("webpack", ["--require", "./scripts/next-windows-trace-globs.cjs", "./node_modules/next/dist/bin/next", "build", "--webpack"],
      { LOCAL_STAGED_BUILD: "1", NODE_OPTIONS: "--max-old-space-size=8192" });
  } finally {
    const after = fs.readFileSync(nextEnv, "utf8");
    if (after !== before && after.replaceAll(".next-staged/", ".next/").trim() === before.trim()) fs.writeFileSync(nextEnv, before);
  }
  checkedDirectory(root, staged);
  const buildId = read(path.join(staged, "BUILD_ID"));
  fs.writeFileSync(stamp, JSON.stringify({ sourceVersion, buildId, fingerprint }), { flag: "wx" });
}

// Modify generated configuration only. Client assets and application code remain byte-identical.
async function normalizeOutput() {
  const dir = artifact(staged);
  const from = path.join(dir, ".next-staged"), to = path.join(dir, ".next");
  if (fs.existsSync(from)) await moveTree(root, from, to);
  checkedDirectory(root, to);
  const server = path.join(dir, "server.js");
  const contents = read(server);
  const match = /^const nextConfig = (.+)$/mu.exec(contents);
  assert.ok(match, "Unexpected server entry");
  const config = JSON.parse(match[1]);
  assert.ok(["./.next-staged", "./.next"].includes(config.distDir));
  config.distDir = "./.next";
  fs.writeFileSync(server, contents.replace(match[0], () => "const nextConfig = " + JSON.stringify(config)) + "\n");
  for (const base of [staged, to]) {
    const file = path.join(base, "required-server-files.json");
    const manifest = json(file);
    assert.ok([".next-staged", ".next"].includes(manifest.config.distDir));
    manifest.config.distDir = ".next";
    manifest.files = manifest.files.map(name => name.replace(/^\.next-staged([/\\])/u, ".next$1"));
    const encoded = JSON.stringify(manifest, null, 2);
    fs.writeFileSync(file, encoded);
    const script = path.join(base, "required-server-files.js");
    if (fs.existsSync(script)) fs.writeFileSync(script, "self.__SERVER_FILES_MANIFEST=" + encoded);
  }
}
const nonRuntime = new Set([
  ".codex-backups", ".codex-evidence", ".codex-snapshots", ".codex-temp", ".logs", ".next-validation",
  ".next-local-acceptance", ".next-local-acceptance-next", ".runtime", ".tmp-e2e", "--output=.codex-evidence",
  "%SystemDrive%", "artifacts", "assets", "backups", "data", "deploy", "docs", "evidence-archive", "prompts",
  "research", "research-output", "runtime", "scripts", "src", "supabase", "tests", "voice-platform", "任务快照", "备份快照",
]);
function sanitize(dir, top = true) {
  assert.ok(dir.startsWith(staged + path.sep) && fs.realpathSync.native(dir) === dir);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    const forbidden = /^(?:\.env(?:\..*)?|\.npmrc|\.secure)$/u.test(entry.name)
      || (top && (nonRuntime.has(entry.name) || entry.name.startsWith(".next-before-")));
    if (entry.isSymbolicLink()) {
      // Never follow checkout aliases into the running preview. Only pnpm links
      // resolving inside dependencies may reach the materialization verifier.
      if (forbidden) fs.unlinkSync(target);
      else {
        const modules = path.join(root, "node_modules") + path.sep;
        assert.ok(target.startsWith(path.join(staged, "standalone", "node_modules") + path.sep)
          && fs.realpathSync.native(target).startsWith(modules), "Unexpected link in candidate");
      }
    } else if (forbidden) {
      assert.ok(fs.realpathSync.native(target) === target);
      fs.rmSync(target, { recursive: entry.isDirectory() });
    } else if (entry.isDirectory()) sanitize(target, false);
  }
}
async function prepare() {
  checkedDirectory(root, staged);
  const expected = json(stamp);
  assert.equal(expected.buildId, read(path.join(staged, "BUILD_ID")));
  assert.equal(expected.fingerprint, computeLocalBuildFingerprint(root).fingerprint);
  log("prepare", { buildId: expected.buildId });
  await normalizeOutput();
  sanitize(artifact(staged));
  run("assets", ["scripts/prepare-next-standalone-assets.mjs", "--service", "web", "--local-candidate"]);
  run("materialize", ["scripts/package-standalone-artifact.mjs", "--verify-materializable-root", artifact(staged), "--root", root, "--service", "web"]);
  run("trace", ["scripts/verify-standalone-trace-boundary.mjs", "--artifact", "--local-candidate"]);
  const actual = build(staged);
  assert.equal(actual.sourceVersion, expected.sourceVersion);
  assert.equal(actual.buildId, expected.buildId);
  writeLocalBuildFingerprintReceipt(root, receipt, expected.fingerprint, true);
}

async function get(port, pathname) {
  assert.ok(pathname.startsWith("/") && !pathname.startsWith("//"));
  const res = await fetch("http://127.0.0.1:" + port + pathname, { redirect: "error", signal: AbortSignal.timeout(7000) });
  if (!res.ok) throw new Error("Preview HTTP " + res.status);
  return res;
}
async function check(port, expected, child) {
  let res;
  for (let n = 0; n < 65; n++) {
    if (child && (child.exitCode !== null || child.signalCode || !child.pid)) throw new Error("Server exited during check");
    try { res = await get(port, "/api/version"); break; }
    catch (e) { if (!child || n === 64) throw e; await delay(200); }
  }
  const version = await res.json();
  assert.equal(version.buildId, expected.buildId);
  assert.equal(version.sourceVersion, expected.sourceVersion);
  const html = await (await get(port, "/")).text();
  for (const type of ["js", "css"]) {
    const url = [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/gu)].map(m => m[1]).find(item => item.split("?")[0].endsWith("." + type));
    assert.ok(url, "Missing " + type + " on landing page");
    const response = await get(port, url);
    assert.ok(response.headers.get("content-type")?.includes(type === "js" ? "javascript" : "css"));
    assert.ok((await response.arrayBuffer()).byteLength > 0);
  }
  log("verified", { port, ...expected });
}
function start(dist, env) {
  const cwd = artifact(dist);
  const child = spawn(process.execPath, [path.join(cwd, "server.js")], {
    env, cwd, windowsHide: true, stdio: "inherit",
  });
  child.on("error", error => log("child-error", { code: error.code }));
  return child;
}
async function retire(child) {
  if (child.pid && child.exitCode === null && !child.signalCode) {
    const ended = new Promise(resolve => child.once("exit", resolve));
    child.kill();
    await ended;
  }
}
async function probe(expected) {
  const child = start(staged, previewProbeEnv());
  try { await check(5002, expected, child); }
  finally { await retire(child); }
}
function stopVerifiedOwner() {
  const script = [
    "$ErrorActionPreference='Stop'",
    "$owners=@(Get-NetTCPConnection -State Listen -LocalPort 5000 | Select-Object -ExpandProperty OwningProcess -Unique)",
    "if($owners.Count -ne 1 -or $owners[0] -ne [int]$env:PREVIEW_PID){throw 'PREVIEW_OWNER_CHANGED'}",
    "$p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$owners[0])",
    "if($p.Name -ne 'node.exe' -or $p.CommandLine.Replace('/','\\').IndexOf($env:PREVIEW_ENTRY,[StringComparison]::OrdinalIgnoreCase) -lt 0){throw 'PREVIEW_OWNER_MISMATCH'}",
    "Stop-Process -Id $owners[0] -Force",
  ].join(";");
  const result = spawnSync("powershell.exe", ["-NonInteractive", "-NoProfile", "-Command", script], {
    windowsHide: true, stdio: "inherit", env: { ...process.env, PREVIEW_ENTRY: path.join(artifact(live), "server.js") },
  });
  assert.equal(result.status, 0, "Cannot safely stop current preview");
}
async function activate(previous, next) {
  assert.match(process.env.PREVIEW_PID || "", /^\d+$/u);
  const env = await preparePreviewSwitch(root);
  verifyLocalBuildFingerprintReceipt(root, receipt, true);
  await check(5000, previous);
  const release = acquire(drain);
  try {
    await assertNoActiveLocalLlmRequests();
    log("switch-start", next);
    const result = await switchPreview(root, {
      stop: stopVerifiedOwner, start: () => start(live, env), retire,
      verify: (child, restored) => check(5000, restored ? previous : next, child),
    });
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void retire(result.child));
    result.child.once("exit", code => { process.exitCode = code ?? 1; });
    if (result.restored) throw new Error("Candidate failed, previous version restored", { cause: result.failure });
    log("switch-complete", next);
  } finally { release(); }
}
const unlock = acquire(lock);
try {
  assert.ok(!fs.existsSync(drain), "Existing build in progress");
  verifyExtractionFeatureLock(root);
  verifyChatReliabilityLock(root);
  const previous = build(live);
  await check(5000, previous);
  if (mode === "stage") await compile();
  if (mode !== "activate") await prepare();
  verifyLocalBuildFingerprintReceipt(root, receipt, true);
  const candidate = build(staged);
  await probe(candidate);
  await check(5000, previous);
  if (mode === "activate") await activate(previous, candidate);
  else recordOperation(root, { stage: "local-build", status: "passed", ...candidate, summary: "独立候选版本启动与资源检查通过", nextAction: "切换本地预览后验证实际交互" });
  log("passed", candidate);
} catch (e) {
  log("failed", { reason: e.message.slice(0, 180) });
  if (mode !== "activate") recordOperation(root, { stage: "local-build", status: "failed", sourceVersion: "", buildId: "", summary: "候选构建或隔离检查未通过", nextAction: "核对阶段日志并重试" });
  console.error(e);
  process.exitCode = 1;
} finally { unlock(); }
