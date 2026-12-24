import assert from "node:assert/strict";

// Run via with-local-admin-session.mjs. Do not emit signed URLs, project
// contents, credentials or identifiers. Only read the current account's media.
export async function main() {
  const origin = process.env.LOCAL_NAV_ORIGIN;
  assert.equal(origin, "http://127.0.0.1:5000");
  assert.ok(process.env.LOCAL_NAV_ADMIN_TOKEN);
  const headers = { Authorization: "Bearer " + process.env.LOCAL_NAV_ADMIN_TOKEN };
  const response = await fetch(origin + "/api/storyboard/projects", { headers, redirect: "error" });
  assert.equal(response.status, 200);
  const { projects } = await response.json();
  const samples = new Map();
  for (const project of [...projects].sort((a, b) => b.cardCount - a.cardCount)) {
    for (const shot of project.cards || []) {
      if (shot.imageStatus !== "done" || !shot.imageUrl) continue;
      const isRecord = /^\/api\/media-history\/content\?recordId=[0-9a-f]{64}$/.test(shot.imageUrl);
      const isAsset = /^[a-f0-9-]{36}$/i.test(shot.imageAssetId || "");
      const path = isRecord ? shot.imageUrl : isAsset ? "/api/media-history/content?assetId=" + shot.imageAssetId : "";
      const type = isRecord ? "record" : isAsset ? "asset" : "other";
      if (samples.has(path) || samples.size >= 8) continue;
      const result = { type, cardCount: project.cardCount, order: shot.order, state: shot.imageMediaState || "" };
      if (path) {
        const start = Date.now();
        const media = await fetch(origin + path, { headers, redirect: "error", signal: AbortSignal.timeout(65000) });
        const bytes = await media.arrayBuffer();
        if (media.ok) {
          assert.match(media.headers.get("content-type") || "", /^image\//);
          assert.ok(bytes.byteLength > 16);
        }
        Object.assign(result, { status: media.status, mime: media.headers.get("content-type"), size: bytes.byteLength, ms: Date.now()-start });
      }
      samples.set(path, result);
    }
  }
  console.log(JSON.stringify({ projects: projects.length, samples: [...samples.values()] }));
}
