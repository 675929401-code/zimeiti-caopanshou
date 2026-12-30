import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const componentPath = path.join(root, "src", "components", "storyboard-workbench.tsx");
const cssPath = path.join(root, "src", "app", "storyboard-workbench", "storyboard-workbench.css");
const [workbench, css, source, media, save, drawer] = await Promise.all([
  readFile(componentPath, "utf8"),
  readFile(cssPath, "utf8"),
  readFile(path.join(root, "src/components/storyboard-media-preview.tsx"), "utf8"),
  readFile(path.join(root, "src/lib/storyboard-history-media.ts"), "utf8"),
  readFile(path.join(root, "src/lib/storyboard-video-save.ts"), "utf8"),
  readFile(path.join(root, "src/components/storyboard-history-drawer.tsx"), "utf8"),
]);

const videoDownload = workbench.slice(workbench.indexOf("const openVideoDownload ="), workbench.indexOf("const downloadStoryboardImage ="));
assert.match(videoDownload, /!card\.videoTaskId/u, "reject records without a task id");
assert.match(videoDownload, /saveStoryboardVideoAs[\s\S]*?readShotFile\(card, title, "video"/u);
assert.match(media, /download: Boolean\(filename\)/u, "use a download-scope ticket");
assert.match(media, /readVerifiedVideo\(\(\) => videoTicket\(shot, access, signal, shotFile/u);
assert.doesNotMatch(videoDownload + save, /triggerDownload|\.click\(|card\.videoUrl/u, "no automatic or playback URL download");
assert.match(videoDownload, /saveFailure\(error\)/u, "surface ticket failures");
assert.match(workbench, /disabled=\{!card\.videoTaskId\}/u);
assert.match(save, /await chooseStoryboardFile\(name\)[\s\S]*?await read\(\)/u);
assert.match(save, /writer\.write\(blob\)[\s\S]*?signal\.throwIfAborted\(\)[\s\S]*?writer\.close\(\)/u);
assert.match(drawer, /await saveStoryboardVideoAs[\s\S]*?await chooseStoryboardFile\(archiveName, true\)/u);
assert.match(drawer, /await manualStoryboardSave\(archive\.blob[\s\S]*?return;[\s\S]*?link\.click/u);
assert.match(drawer, /onClick=\{\(\) => onLocate\(project\.id\)\}/u, "the project title resumes the entire storyboard");
assert.match(source, /const PREVIEW_ZOOM_MIN = 0\.7;/u, "preview minimum zoom must be 70%");
assert.match(source, /const PREVIEW_ZOOM_MAX = 1\.4;/u, "preview maximum zoom must be 140%");
assert.match(source, /createPortal\([\s\S]*document\.body/u, "the lightbox must portal to document.body");
assert.match(source, /role="toolbar" aria-label="媒体预览工具栏"/u, "the lightbox toolbar must be named");
assert.match(source, /document\.addEventListener\("keydown", closeOnEscape, true\)/u, "Escape must close the lightbox from the capture phase");
assert.match(source, /event\.target === event\.currentTarget && close\(\)/u, "backdrop clicks must close the lightbox");
assert.match(source, /requestFullscreen\(\)/u, "the lightbox must offer native fullscreen");
assert.match(source, /<video[^>]*controls controlsList="nodownload" playsInline[\s\S]*?<VideoPreview \{\.\.\.media\} autoPlay/u, "lightbox video must keep controls and inline playback");

assert.match(css, /\.sbw-lightbox\s*\{[\s\S]*?z-index:\s*1100;/u, "portal lightbox must clear the application stacking contexts");
assert.match(css, /\.sbw-lightbox-toolbar button:focus-visible/u, "toolbar controls must expose keyboard focus");
assert.match(css, /\.sbw-lightbox-stage\s*\{[\s\S]*?overflow:\s*auto;/u, "zoomed media must remain navigable");

console.log(JSON.stringify({
  ok: true,
  checks: 23,
  providerCalls: 0,
  generationCalls: 0,
  billingWrites: 0,
}, null, 2));
