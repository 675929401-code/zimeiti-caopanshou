import assert from "node:assert/strict";
import { VideoLocalAutoCache } from "../src/lib/video-local-auto-cache";

async function main() {
  // Like browser fetch, a detached call is allowed but a cache instance is not a Window.
  const calls: string[] = [];
  async function read(this: unknown, input: RequestInfo | URL) {
    if (this != null && this !== globalThis) throw new TypeError("Illegal invocation");
    const url = new URL(String(input), "https://example.invalid");
    assert.equal(url.pathname, "/api/video/history");
    assert.equal(url.searchParams.get("taskId"), "owned-task");
    calls.push(url.searchParams.get("surface") || "");
    return Response.json({ tasks: [] });
  }
  for (const surface of ["video-page", "storyboard-workbench"] as const) {
    const cache = new VideoLocalAutoCache({
      userId: "isolated", token: "isolated", surface, fetcher: read,
      sessionFactory: () => ({
        save: async () => { throw Error("Incomplete history cannot be saved"); },
        dispose() {}, applyTombstones: async () => {},
      }),
    });
    try {
      const first = cache.enqueue("owned-task");
      assert.equal(cache.enqueue("owned-task"), first);
      assert.equal((await first).state, "unavailable");
    } finally { cache.dispose(); }
  }
  assert.deepEqual(calls, ["video-page", "storyboard-workbench"]);
  console.log("PASS: native receiver, exact task, both surfaces, deduplication and incomplete history");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
