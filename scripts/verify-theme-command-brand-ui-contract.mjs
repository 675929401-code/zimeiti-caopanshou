import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFile(path.join(root, relative), "utf8");

const [themes, crystal, layout, adminPage, brandPanel] = await Promise.all([
  read("src/lib/themes.ts"),
  read("src/app/theme-crystal-aurora.css"),
  read("src/app/layout.tsx"),
  read("src/app/admin/page.tsx"),
  read("src/components/admin/platform-brand-settings-panel.tsx"),
]);

assert.match(themes, /LIGHT_THEMES[^=]*= \["soft-white"\]/u);
assert.match(themes, /黑曜底座、青绿与曜蓝双色结构光/u);
assert.match(layout, /var lightThemes = /u);
assert.match(layout, /lightThemes\.indexOf\(selectedTheme\) >= 0 \? 'light' : 'dark'/u);
assert.match(crystal, /--crystal-brand-gradient: linear-gradient\(112deg, #0f8f87 0%, #168fa6 48%, #2f70e8 100%\)/u);
assert.match(crystal, /data-theme="crystal-aurora"\]\[data-mode="dark"\][\s\S]*\.swh-loop/u);
assert.match(crystal, /\.login-form-shell \.login-panel[\s\S]*linear-gradient\(145deg, rgba\(8, 45, 53, \.97\), rgba\(3, 25, 33, \.98\)\)/u);
assert.doesNotMatch(crystal, /data-theme="crystal-aurora"\]\[data-mode="light"\]/u);

assert.doesNotMatch(adminPage, /admin-ops-patrol-surface/);

assert.match(brandPanel, /data-testid="brand-advanced-assets"/u);
assert.match(brandPanel, /使用主 Logo 自动适配/u);
assert.match(brandPanel, /\/api\/admin\/branding\/assets\/\$\{assetId\}/u);
assert.equal((brandPanel.match(/brand-actions-sticky/gu) || []).length, 1);
assert.doesNotMatch(brandPanel, /brand-actions-bottom/u);

console.log("theme and brand UI contract verification passed");
