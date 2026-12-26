import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { checkedDirectory, disposePreview, switchPreview } from "./local-preview-switch.mjs";

const base = path.resolve(".codex-evidence");
fs.mkdirSync(base, { recursive: true });
checkedDirectory(process.cwd(), ".codex-evidence");
for (const fault of ["none", "busy", "start", "health", "missing"]) {
  const root = fs.mkdtempSync(path.join(base, "switch-test-"));
  try {
    for (const name of [".next", ".next-staged"]) {
      if (fault === "missing" && name === ".next-staged") continue;
      fs.mkdirSync(path.join(root, name));
      fs.writeFileSync(path.join(root, name, "BUILD_ID"), name);
    }
    const read = () => fs.readFileSync(path.join(root, ".next", "BUILD_ID"), "utf8");
    const calls = [];
    const action = () => switchPreview(root, {
      stop() { if (fault === "busy") throw new Error("busy"); calls.push("stop"); },
      start() {
        calls.push("start " + read());
        if (fault === "start" && read() === ".next-staged") throw new Error("start");
        return read();
      },
      verify(id, restored) {
        assert.equal(id, restored ? ".next" : ".next-staged");
        if (!restored && fault === "health") throw new Error("health");
      },
      retire(id) { calls.push("retire " + id); },
    });
    if (fault === "busy" || fault === "missing") {
      await assert.rejects(action, fault === "busy" ? /busy/ : /ENOENT/);
      assert.deepEqual(calls, []);
    } else {
      const result = await action();
      assert.equal(result.restored, fault !== "none");
      assert.deepEqual(fs.readdirSync(path.join(root, ".codex-backups")), []);
      await assert.rejects(disposePreview(root, path.join(root, ".next")));
      const kept = path.join(root, ".codex-backups", "version-history");
      fs.mkdirSync(kept);
      await assert.rejects(disposePreview(root, kept));
      assert.ok(fs.existsSync(kept));
      if (fault === "health") assert.deepEqual(calls, ["stop", "start .next-staged", "retire .next-staged", "start .next"]);
    }
    assert.equal(read(), fault === "none" ? ".next-staged" : ".next");
    assert.throws(() => checkedDirectory(root, ".."));
  } finally {
    const target = checkedDirectory(base, root);
    assert.ok(path.basename(target).startsWith("switch-test-"));
    fs.rmSync(target, { recursive: true });
  }
}
console.log("PASS isolated preview switch, busy and missing guards, startup and health rollback");
