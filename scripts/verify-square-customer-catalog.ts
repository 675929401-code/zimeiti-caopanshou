import assert from "node:assert/strict";
import { squareBlurbs } from "../src/components/square-card-copy";
import { BIP_CATEGORY, BIP_STEPS, MEME_STORYBOARD_DIRECTOR_ID, displayCategory } from "../src/lib/business-ip/catalog";
import { isAgentAuthorizedInSnapshot, isAgentNavigationKey } from "../src/lib/agent-category-access";
import {
  COPY, DIRECTORS, GROWTH, INDUSTRIES, PET, SALES, SEO, TOPICS, buildSquareCatalog, sectionKey,
} from "../src/lib/square-agent-catalog";

const entry = (id: string, categoryKey = GROWTH) => ({ id, categoryKey });
const petTopic = "agent-1780772008253-ovbfuh";
const petSales = "agent-1780839293491-ggk5ys";
const petStore = "agent-1787153462804-ph8kxr";
const title = "agent-1780923067268-063x5v";
const roof = "agent-1782871432953-wx87x4";
const topic = "agent-1780939599011-hjfgxi";
const script = BIP_STEPS[4].id;
const input = [
  ...BIP_STEPS.map(s => entry(s.id, BIP_CATEGORY)), entry(petTopic), entry(topic), entry(petSales, COPY),
  entry(petStore, COPY), entry(title, COPY), entry(roof), entry(MEME_STORYBOARD_DIRECTOR_ID, DIRECTORS),
  entry("agent-1781376474670-84op7u", COPY), entry("agent-1780929078162-olr3no", COPY),
  entry("agent-1787161738630-t7qtxj", COPY),
];
const catalog = buildSquareCatalog(input);
assert.deepEqual(catalog.categories.map(t => t.key), [BIP_CATEGORY, TOPICS, COPY, DIRECTORS, SEO, SALES, INDUSTRIES]);
assert.equal(catalog.main.size, input.length);
assert.equal(catalog.main.get(title), SEO);
assert.equal(catalog.main.get(petTopic), TOPICS);
assert.equal(catalog.main.get(script), BIP_CATEGORY);
assert.equal(catalog.main.get(petSales), SALES);
assert.equal(catalog.main.get(petStore), INDUSTRIES);
assert.ok(catalog.terms(roof).includes("陶瓷瓦"));
assert.ok(catalog.priority(topic, "选题") < catalog.priority(script, "选题"));
assert.deepEqual([...catalog.select(BIP_CATEGORY, false)!.rank.keys()], BIP_STEPS.map(s => s.id));
assert.equal(catalog.categories[0].label,"商业定位");
assert.deepEqual([...catalog.select(INDUSTRIES, false)!.rank.keys()], [petStore, roof]);
assert.equal(catalog.select(PET, false),undefined);
assert.equal(catalog.select(COPY, false)?.rank.size, 3);
assert.equal(catalog.select(COPY, true)?.rank.size, 3);
assert.deepEqual(catalog.select(sectionKey(COPY, "rewrite"), false)?.rank, catalog.select(COPY,false)?.rank);
const placed=catalog.categories.flatMap(t=>t.sections.flatMap(s=>s.ids));
assert.equal(new Set(placed).size,placed.length);
assert.equal(placed.length,input.length);
assert.equal(catalog.select(SEO, false)?.rank.size, 1);
assert.equal(catalog.select("favorites", false), undefined);
for (const key of [TOPICS, SALES, SEO, INDUSTRIES, PET, sectionKey(COPY, "style")]) assert.ok(!isAgentNavigationKey(key));

const internal = buildSquareCatalog([entry(petTopic, "自用"), entry(title, "category:separate"), entry(petSales, "custom_cat_private")]);
assert.equal(internal.categories.length, 0);
assert.equal(internal.tracks.length, 0);
assert.equal(internal.terms(petTopic), "");
assert.equal(internal.terms(title), "");
const one = buildSquareCatalog([entry(petStore, COPY)]);
assert.equal(one.select(PET, false),undefined);
assert.deepEqual(one.categories.map(c => c.key), [INDUSTRIES]);
const noPets = buildSquareCatalog([entry(title, COPY), entry(script, BIP_CATEGORY)]);
assert.equal(noPets.select(PET, false), undefined);
assert.equal(noPets.select(TOPICS, false), undefined);
assert.equal(noPets.select(COPY,false),undefined);
assert.deepEqual([...noPets.select(BIP_CATEGORY, false)!.rank.keys()], [script]);
const renamed = { id: topic, category: "引流带货", name: "新名字" };
assert.equal(buildSquareCatalog([entry(renamed.id, displayCategory(renamed))]).main.get(topic), TOPICS);
assert.ok(!isAgentAuthorizedInSnapshot(renamed, new Set([topic]), new Set([TOPICS])));
// Keep the old names searchable, and never replace an administrator's tailored title or description.
for (const [id, original, label, prefix, output] of [
  ["agent-aiweb-1a6d2786c028", "AI品牌铸造", "AI 产品定位", "为AI", "产品名称和简介"],
  ["agent-aiweb-acc625791107", "实体号起盘师", "门店账号起步", "让实体", "首批拍摄选题"],
]) {
  const directory = buildSquareCatalog([entry(id)]);
  assert.equal(directory.cardName(id, original), label);
  assert.equal(directory.cardName(id, "定制名称"), "定制名称");
  assert.equal(buildSquareCatalog([entry(id, "自用")]).cardName(id, original), original);
  assert.ok(directory.terms(id).includes(label.toLowerCase().replace(/\s/g, "")));
  assert.ok(squareBlurbs(original, prefix)[0].includes(output));
  assert.equal(squareBlurbs(original, "定制说明")[0], "定制说明");
}
assert.equal(catalog.select("__recent_agents__", false), undefined);
const future = buildSquareCatalog([entry("new", COPY), entry(script, BIP_CATEGORY)]);
assert.ok(future.select(COPY, false)?.rank.has("new"));
console.log("Square customer categories, reuse, restricted catalogs and search passed.");
