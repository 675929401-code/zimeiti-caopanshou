import assert from "node:assert/strict";
import { localDevelopmentSet, reviewedPromotion } from "./lib/release-development-files.mjs";

const manifest = "deploy/policies/local-development-files.v1.json";
const optional = ["scripts/verify-opt-a.ts", "scripts/verify-opt-b.mjs", "scripts/verify-opt-c.ts"];
const digest = "a".repeat(64);
const spec = paths => ({ schemaVersion: 1, paths, reviewedSha256: Object.fromEntries(paths.map(name => [name, digest])) });
const input = spec(optional);
const file = name => ({ path: name, bytes: 20, sha256: digest });
function select({ body = "", missing, required = [] } = {}) {
  const guard = localDevelopmentSet(manifest, input);
  const files = [manifest, "package.json", "scripts/verify-never-reviewed.mjs", ...optional]
    .filter(name => name !== missing).map(file);
  guard.observe(manifest, Buffer.from(JSON.stringify(input)));
  guard.observe("package.json", Buffer.from(body));
  guard.observe(optional[0], Buffer.from('import "./verify-opt-b.mjs"'));
  guard.observe(optional[1], Buffer.from('require("./verify-opt-a")'));
  const failures = [];
  return { ...guard.partition(files, required, failures), failures };
}
assert.equal(select().stats.bytes, 60);
assert.ok(select().retained.some(f => f.path.includes("never-reviewed")));
for (const body of ['node ./scripts/verify-opt-a.ts', 'import "./verify-opt-a.js"', 'scripts\\verify-opt-a.ts',
  'path.join("scripts", "verify-opt-a.ts")', 'node ./scripts/verify-opt-b.mjs']) {
  const result = select({body});
  assert.deepEqual(result.stats.includedDependencies, optional.slice(0, 2));
  assert.deepEqual(result.failures, []);
}
assert.equal(select({ required: [optional[2]] }).stats.files, 2);
assert.equal(select({ body: 'node scripts/verify-opt-b.mjs', missing: optional[0] }).failures.length, 1);
assert.equal(select({ missing: manifest }).failures.length, 1);
for (const name of ["src/app/page.tsx","public/video.mp4","scripts/verify-release-workflow.mjs",
  "scripts/../a.ts", "scripts/verify-*.ts", "scripts/verify-backup.mjs","supabase/migrations/test.sql",optional[0]]) {
  assert.throws(() => localDevelopmentSet(manifest, spec([...optional, name])));
}
assert.throws(() => localDevelopmentSet("other.json", input));
assert.throws(() => localDevelopmentSet(manifest, { ...input, reviewedSha256: {} }));
const oldNote = "docs/本地核对（示例）验收报告-2026-09-21.md";
assert.throws(() => localDevelopmentSet(manifest, spec(["docs/部署验收报告-2026-09-21.md"])));
const guarded = localDevelopmentSet(manifest, spec([...optional, oldNote]));
const old = spec(optional);
const prior = localDevelopmentSet(manifest, old).optional;
const incoming = new Set([optional[0]]);
const indexed = new Set(optional);
const accept = (file, tracked, target, actual) => reviewedPromotion(file, tracked, target, prior, old, actual);
assert.equal(accept(optional[0], indexed, incoming, digest), true);
assert.equal(accept(optional[0], new Set(), incoming, digest), false);
assert.equal(accept(optional[1], indexed, incoming, digest), false);
assert.equal(accept(optional[0], indexed, incoming, "f".repeat(64)), false);
assert.equal(accept("scripts/verify-other.ts", indexed, incoming, digest), false);
const fixtures = [manifest, "src/work.ts", ...optional, oldNote].map(file);
guarded.observe(optional[0], Buffer.from('import "./verify-opt-b.mjs"'));
assert.equal(guarded.partition(fixtures, [], []).stats.files, 4);
fixtures[2].sha256 = "b".repeat(64);
const promoted = guarded.partition(fixtures, [], []);
assert.deepEqual(promoted.stats.changedSinceReview, [optional[0]]);
assert.deepEqual(promoted.stats.includedDependencies, optional.slice(0, 2));
guarded.observe("src/work.ts", Buffer.from(encodeURIComponent(oldNote.slice(5))));
assert.ok(guarded.partition(fixtures, [], []).retained.some(item => item.path === oldNote));
console.log("PASS release development manifest, transitive references, missing files, scope and cycles");
