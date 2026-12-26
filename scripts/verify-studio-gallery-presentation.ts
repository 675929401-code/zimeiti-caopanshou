import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { squareBlurbs } from "../src/components/square-card-copy";
import { resolveAgentAvatarUrl } from "../src/lib/utils";
import { nativeHistoryCoverPath, nativeHistoryMediaPath, projectNativeHistoryMedia } from "../src/lib/native-history-contract";

const poster = "/api/video/thumbnail/item-8?scope=studio";
const original = "/api/video/storage/item-8";
assert.equal(nativeHistoryCoverPath(poster), poster);
assert.equal(nativeHistoryMediaPath(poster), "");
for (const invalid of ["https://outside.invalid/cover", "//outside.invalid/cover", "/api/video/thumbnail/../user", "/api/video/storage/abc", "/api/other"]) {
  assert.equal(nativeHistoryCoverPath(invalid), "");
}
const asset = projectNativeHistoryMedia({ kind: "video", previewPath: original, thumbnailPath: poster }, "assets");
assert.ok("metadata" in asset);
assert.equal(asset.url, original);
assert.equal(asset.metadata?.cover, poster);
for (const name of ["Prompt工程师", "AI智能体品牌形象设计师"]) {
  assert.ok(squareBlurbs(name, "暂无描述")[0]);
  assert.deepEqual(squareBlurbs(name, ""), squareBlurbs(name, "暂无描述"));
  assert.equal(squareBlurbs(name, "自定义介绍")[0], "自定义介绍");
}

const changes = [["agent-1787160182534-uk29g4","30"],
  ["agent-bip-script-2","17"],
  ["agent-1780839293491-ggk5ys","06"],
  ["agent-aiweb-ffdcb333b52a","18"],
  ["agent-aiweb-6facd43bb0bb","10"],
  ["agent-aiweb-bd647c4a4adf","15"],
  ["agent-aiweb-acc625791107","18"],
  ["agent-aiweb-780dd9d21bb2","27"],
  ["agent-aiweb-1a6d2786c028","33"],
  ["agent-1781436844473-9zws4v","24"],
  ["agent-1787158019361-luhpqn","06"],
  ["agent-1787158019786-j1eah4","24"],
  ["agent-1787158020426-97mzw2","30"],
  ["agent-1787158020744-6hgopa","06"],
  ["agent-1787158021072-bwsuu5","24"],
  ["agent-1787160183517-6ofqqk","06"],
  ["agent-1787160183824-6gb7lr","23"],
  ["agent-1780656574520-0rmuao","24"],
  ["agent-aiweb-3f05b2dd7c42","26"],
  ["agent-aiweb-a1b50b0bc5bc","27"]];
const seen = new Set<string>();
for (const [id, fallback] of changes) {
  const url = resolveAgentAvatarUrl(id, "", `/avatars/cute-semantic/agent-cute-${fallback}.webp`);
  assert.match(url, /^\/avatars\/roles-v1\//);
  assert.equal(resolveAgentAvatarUrl(id, "", "/uploads/custom.png"), "/uploads/custom.png");
  assert.equal(resolveAgentAvatarUrl(id, "", ""), url);
  seen.add(readFileSync("public" + url).toString("base64"));
}
assert.equal(seen.size, changes.length);
console.log("PASS gallery portraits, editable descriptions and scoped media thumbnails");
