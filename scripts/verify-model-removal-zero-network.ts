import assert from "node:assert/strict";
import { removeModelRow, type RemovalNotice } from "../src/components/admin/model-row-removal";
import { parseRemovalTarget, planModelRemoval, RemovalConflict } from "../src/lib/server/model-pool-removal";
import { configurationSha256, type ModelPoolSnapshot } from "../src/lib/platform-configuration-contract";

const id = "video-01";
const target = parseRemovalTarget(new URLSearchParams({ model_type: "video", id, updated_at: "" }));
assert.deepEqual(target, { type: "video", id, updatedAt: null });
for (const bad of ["model_type=video&id=v", "model_type=video&id=v&updated_at=bad", "model_type=video&id=v&updated_at=&id=x",
  "model_type=text&id=v&updated_at=", "model_type=video&id=ad17cafe-1&updated_at=", "model_type=agent&id=x&updated_at="]) {
  assert.throws(() => parseRemovalTarget(new URLSearchParams(bad)), RemovalConflict);
}
const entry = (kind: string, key: string, table: string) => ({
  kind, id: key, catalogState: "enabled", pricing: { unit: 1 }, configuration: { legacyTable: table, legacyId: key },
});
const models = [entry("image", id, "cover_models"), entry("agent", "a", "llm_models"),
  entry("video", "v", "video_models"), entry("video", id, "video_models")];
const snapshot = { models } as unknown as ModelPoolSnapshot;
assert.equal(planModelRemoval(snapshot, target).hash, configurationSha256({ models: models.slice(0, 3) }));
assert.equal(planModelRemoval(snapshot, { ...target, id: "legacy" }).hash, configurationSha256(snapshot));
assert.throws(() => planModelRemoval({ ...snapshot, models: snapshot.models.slice(0, 3) }, { ...target, id: "v" }), RemovalConflict);
assert.throws(() => planModelRemoval({ ...snapshot, models: [...snapshot.models, snapshot.models[3]] }, target), RemovalConflict);

async function main() {
  const original = globalThis.fetch;
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { querySelectorAll: () => [] } });
  const ok = { deleted: true, model_type: "video", id };
  const scenarios = [
    { first: ok, code: 200, commit: true },
    { first: { error: "busy" }, code: 409, commit: false },
    { first: { error: "denied" }, code: 403, commit: false },
    { first: { staged: true, deleted: false }, code: 202, check: { ...ok, deleted: false }, commit: false },
    { first: { ...ok, id: "other" }, code: 200, check: { ...ok, model_type: "text" }, commit: false },
    { first: null, code: 0, check: ok, commit: true },
    { first: null, code: 0, check: null, commit: false },
  ];
  try {
    for (const example of scenarios) {
      let commits = 0;
      const calls: string[] = [];
      const notices: RemovalNotice[] = [];
      globalThis.fetch = async (url, init) => {
        assert.equal(String(url), "/api/admin/models/remove?model_type=video&id=video-01&updated_at=");
        calls.push(init?.method || "GET");
        const reply = calls.length === 1 ? example.first : example.check;
        if (!reply) throw Error("lost");
        return Response.json(reply, { status: calls.length === 1 ? example.code : 200 });
      };
      await removeModelRow({ id, type: "video", name: "test", updatedAt: "", authHeaders: {},
        commit: () => { commits++; }, notice: value => notices.push(value) });
      assert.equal(commits, Number(example.commit));
      assert.deepEqual(calls, "check" in example ? ["DELETE", "GET"] : ["DELETE"]);
      assert.equal(notices.length, 1);
      assert.equal(!!notices[0].error, !example.commit);
    }
  } finally {
    globalThis.fetch = original;
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  }
  console.log(JSON.stringify({ passed: true, clientCases: scenarios.length, scope: "single model", network: 0 }));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
