import assert from "node:assert/strict";
import { BIP_CATEGORY, BIP_STEPS } from "../src/lib/business-ip/catalog";
import { COPY, GROWTH, INDUSTRIES, singleLevelSquareLayout, buildSquareCatalog, type SquareLayout } from "../src/lib/square-agent-catalog";
import { displayFilter, members, moveCards, placementOptions, references, reorderCards } from "../src/lib/square-arrangement";
import { findSection, layoutError, squareAdminIndex } from "../src/lib/square-layout";

const fixture = (): SquareLayout => ({
  order: ["a","b","c","d","e"],
  tabs: [
    {key:"sq-a",label:"文案创作",sections:[{key:"start",label:"口播",ids:["a","b","c"]}]},
    {key:"sq-b",label:"选题策划",sections:[{key:"only",label:"选题",ids:["d","e"]}]},
    {key:"sq-c",label:"新分类",sections:[{key:"only",label:"常用",ids:[]}]},
  ],
  tracks:[
    {key:"sq-p",label:"宠物赛道",sections:[{key:"video",label:"全流程",ids:["a"]}]},
    {key:"sq-s",label:"第二赛道",sections:[{key:"video",label:"全流程",ids:[]}]},
  ],
});
const a="sq-a::start", b="sq-b::only", c="sq-c::only", pet="sq-p::video", track="sq-s::video";
const ids=(d:SquareLayout,path:string)=>findSection(d,path)!.ids;
const validate=(d:SquareLayout)=>assert.equal(layoutError(d,new Set(fixture().order)),"");

{
  const d=fixture();
  const old=structuredClone(d.tabs);
  assert.deepEqual(moveCards(d,["a","b","b","d","internal"],"all",pet,"a"),{added:2,kept:2,skipped:1});
  assert.deepEqual(ids(d,pet),["b","d","a"]);
  assert.deepEqual(d.tabs,old);
  moveCards(d,["d"],pet,track);
  assert.deepEqual(references(d,"d"),[b,pet,track]);
  moveCards(d,["d"],pet,a);
  assert.deepEqual(references(d,"d"),[a,pet,track]);
  assert.equal(placementOptions(d,["d"],pet).existing,1);
  moveCards(d,["d"],"all",c);
  assert.deepEqual(references(d,"d"),[c,pet,track]);
  validate(d);
}
{
  const d=fixture();
  moveCards(d,["b","d"],a,c);
  assert.deepEqual(ids(d,c),["b","d"]);
  assert.deepEqual(ids(d,a),["a","c"]);
  assert.deepEqual(ids(d,b),["e"]);
  moveCards(d,["b","e"],c,c,"d");
  assert.deepEqual(ids(d,c),["b","e","d"]);
  assert.deepEqual(ids(d,b),[]);
  moveCards(d,["a"],"all",c);
  assert.deepEqual(references(d,"a"),[c,pet]);
  assert.equal(reorderCards(d,["b","e"],"sq-c","a",true),true);
  assert.deepEqual(ids(d,c),["d","a","b","e"]);
  assert.deepEqual(d.order,fixture().order);
  assert.equal(reorderCards(d,["c"],"sq-c","d",true),false);
  assert.equal(reorderCards(d,["b","d"],"all","a",false),true);
  assert.deepEqual(d.order,["b","d","a","c","e"]);
  validate(d);
}
{
  const d=fixture();
  ids(d,b).push("a");
  assert.match(layoutError(d,new Set(d.order)),/一个常规分类/);
  moveCards(d,["a"],"all",c);
  const index=squareAdminIndex(d,[...d.order.map(id=>({id})),{id:"admin",category:"自用"}]);
  assert.deepEqual(members(d.tabs[0]),["b","c"]);
  assert.deepEqual(displayFilter(d,a,index.filters)?.ids,["b","c"]);
  assert.deepEqual(displayFilter(d,"internal",index.filters)?.ids,["admin"]);
  assert.equal(index.business.has("admin"),false);
  assert.deepEqual(references(d,"a"),[c,pet]);
  assert.equal(reorderCards(d,["a"],"all","a",true),false);
  validate(d);
  d.tabs[0].sections.push({key:"second",label:"第二层",ids:[]});
  assert.match(layoutError(d,new Set(d.order)),/一层/);
}
{
  const steps=BIP_STEPS.map(s=>s.id);
  const brand="agent-aiweb-1a6d2786c028", tool="extra";
  const old:SquareLayout={order:[...steps,brand,tool],tracks:[],tabs:[
    {key:BIP_CATEGORY,label:"商业IP",sections:[
      {key:"steps",label:"七步主流程",ids:steps},{key:"special",label:"专项定位工具",ids:[brand,tool]}]},
    {key:INDUSTRIES,label:"行业专区",sections:[{key:"ai",label:"AI 产品",ids:[brand]}]},
    {key:GROWTH,label:"运营转化",sections:[{key:"growth",label:"转化",ids:[tool,steps[6]]}]},
    {key:COPY,label:"文案创作",sections:[{key:"write",label:"写",ids:[steps[4]]}]},
  ]};
  const d=singleLevelSquareLayout(old);
  assert.deepEqual(d.tabs[0].sections[0].ids,steps);
  assert.equal(d.tabs[0].label,"商业定位");
  assert.equal(d.tracks.length,0);
  assert.equal(layoutError(d,new Set(old.order)),"");
  assert.deepEqual(d,singleLevelSquareLayout(d));
  assert.equal(old.tabs[0].sections.length,2);
  moveCards(d,[steps[4]],"all",COPY+"::write");
  assert.deepEqual(d,singleLevelSquareLayout(d));
  const front=buildSquareCatalog(d.order.map(id=>({id,categoryKey:COPY})),d);
  assert.equal(front.select(BIP_CATEGORY,false)?.rank.size,6);
  assert.equal(front.main.get(steps[4]),COPY);
  assert(front.select(COPY,false)?.rank.has(steps[4]));
}
console.log("Single categories, bulk moves, independent tracks, migration, ordering and filters passed.");
