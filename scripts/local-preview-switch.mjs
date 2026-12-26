import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export function checkedDirectory(root, relative) {
  const base = fs.realpathSync.native(root);
  const target = path.resolve(base, relative);
  assert.ok(target.startsWith(base + path.sep), "Outside local preview");
  assert.ok(!fs.lstatSync(target).isSymbolicLink() && fs.statSync(target).isDirectory());
  assert.equal(fs.realpathSync.native(target), target, "Linked preview directory");
  return target;
}

export function archiveName(root, prefix) {
  const backup = path.join(root, ".codex-backups");
  if (!fs.existsSync(backup)) fs.mkdirSync(backup);
  return path.join(checkedDirectory(root, ".codex-backups"), prefix + "-" + randomUUID());
}

export async function moveTree(root, source, target) {
  const from = checkedDirectory(root, source);
  const to = path.resolve(root, target);
  assert.ok(to.startsWith(fs.realpathSync.native(root) + path.sep) && !fs.existsSync(to));
  assert.equal(fs.realpathSync.native(path.dirname(to)), path.dirname(to));
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(from, to); return; }
    catch (e) {
      if (!["EBUSY", "EPERM", "EACCES"].includes(e.code) || attempt >= 16) throw e;
      await delay(125);
    }
  }
}

// Only the switch owns these temporary directories. Never follow pnpm links
// or clean unrelated backups, the running tree or an unverified candidate.
export async function disposePreview(root, directory) {
  const parent = checkedDirectory(root, ".codex-backups");
  const target = checkedDirectory(parent, directory);
  assert.equal(path.dirname(target), parent);
  assert.match(path.basename(target), /^(previous-preview|unused-candidate)-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u);
  const buildFile = path.join(target, "BUILD_ID");
  assert.ok(fs.existsSync(buildFile) || fs.existsSync(path.join(target, "diagnostics")), "Missing build identity");
  for (const name of fs.readdirSync(target, { withFileTypes: true })) {
    assert.ok(!name.isSymbolicLink() && !/^(?:\.env(?:\.|$)|\.secure|\.git|\.npmrc|uploads|pgdata)/u.test(name.name));
  }
  await fs.promises.rm(target, { recursive: true, maxRetries: 3, retryDelay: 250 });
}

// Rollback is available until verify succeeds. Housekeeping must never stop
// a verified server or attempt to restore a partially removed directory.
export async function switchPreview(root, { stop, start, verify, retire }) {
  const active = checkedDirectory(root, ".next");
  const staged = checkedDirectory(root, ".next-staged");
  const backup = archiveName(root, "previous-preview");
  let saved = false, installed = false, child;
  await stop();
  try {
    await moveTree(root, active, backup);
    saved = true;
    await moveTree(root, staged, active);
    installed = true;
    child = await start();
    await verify(child, false);
  } catch (failure) {
    if (child) await retire(child);
    if (installed) await moveTree(root, active, staged);
    if (saved) await moveTree(root, backup, active);
    const restored = await start();
    await verify(restored, true);
    return { child: restored, restored: true, failure };
  }
  try {
    await disposePreview(root, backup);
  } catch (error) {
    console.warn("旧预览暂时无法清理", path.basename(backup), error.code || error.message);
    return { child, restored: false, pendingCleanup: backup };
  }
  return { child, restored: false };
}
