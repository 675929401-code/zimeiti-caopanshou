import assert from "node:assert/strict";
import { readMarketplaceLayout, resolveMarketplaceCard, serializeMarketplaceLayout } from "../src/lib/marketplace-layout";
import { projectShortcutLayout, safeShortcutSvg } from "../src/lib/shortcut-layout";

const legacy = JSON.stringify({ cardHeight: 116, globalTitleSize: 19 });
const base = readMarketplaceLayout(null, legacy);
assert.equal(base.card.cardHeight, 116);
const chosen = readMarketplaceLayout({
  card: { cardHeight: 140, cardBg: "#145355", apiKey: "ignored" },
  nav: { fontSize: 25, iconSize: 26, buttonPaddingX: 60, buttonPaddingY: 40, buttonGap: 26, containerPaddingY: 12 },
  category: { tagBorderRadius: 13 },
  categoryOverrides: {
    "selected-category": { cardHeight: 172, titleFontSize: 25, descColor: "#343" },
    "unsafe-style": { cardBg: "url(https://example.invalid/)", cardHeight: "giant" },
  },
});
assert.equal(chosen.card.cardHeight, 140);
assert.equal(chosen.nav.fontSize, 16);
assert.equal(chosen.nav.iconSize, 20);
assert.equal(chosen.nav.buttonPaddingX, 12);
assert.equal(chosen.nav.buttonPaddingY, 4);
assert.equal(chosen.nav.buttonGap, 8);
assert.equal(chosen.nav.containerPaddingY, 4);
assert.equal(base.nav.fontSize, 15);
assert.deepEqual(
  readMarketplaceLayout({ nav: { fontSize: 14, iconSize: 17, buttonGap: 5 } }).nav,
  { ...base.nav, fontSize: 14, iconSize: 17, buttonGap: 5 },
);
assert.equal(chosen.category.tagBorderRadius, 13);
assert.equal(resolveMarketplaceCard(chosen, "selected-category").cardHeight, 172);
assert.equal(resolveMarketplaceCard(chosen, "selected-category").cardBg, "#145355");
assert.equal(resolveMarketplaceCard(chosen, "unknown").cardHeight, 140);
assert.ok(!Object.hasOwn(chosen.card, "apiKey"));
assert.ok(!chosen.categoryOverrides?.["unsafe-style"]);
const saved = serializeMarketplaceLayout(chosen, null, legacy);
assert.equal(JSON.parse(saved).card.globalTitleSize, 19);
assert.deepEqual(readMarketplaceLayout(saved), chosen);
assert.deepEqual(readMarketplaceLayout(serializeMarketplaceLayout({ ...chosen, categoryOverrides: undefined }, saved)), {
  card: chosen.card, nav: chosen.nav, category: chosen.category,
});
const shortcuts = projectShortcutLayout([]);
assert.ok(shortcuts.every(item => item.builtIn && safeShortcutSvg(item.icon_svg)));
const cover = shortcuts.find(item => item.link_value === "/cover")!;
const hidden = projectShortcutLayout([{ ...cover, is_active: false }]);
assert.equal(hidden.filter(item => item.link_value === "/cover").length, 1);
assert.equal(hidden.find(item => item.link_value === "/cover")?.is_active, false);
assert.ok(!projectShortcutLayout([{ ...cover, title: "文案提取", link_value: "/extract" }]).some(item => item.link_value === "/extract"));
assert.equal(safeShortcutSvg("<foreignObject />"), "");
console.log(JSON.stringify({ status: "PASS", checks: 23, compactNavigation: true, categoryOverride: true, legacyCardFallback: true, shortcuts: true }));
