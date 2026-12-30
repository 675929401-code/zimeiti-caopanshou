import assert from "node:assert/strict";
import {adminRequirementForRequest} from "../src/lib/admin-governance";
import {buildSquareCatalog, initialSquareLayout, projectSquareLayout, COPY} from "../src/lib/square-agent-catalog";
import {squareAdminIndex,findSection, layoutError, moveItem, placeCard, retainUnavailable, unassignedIds} from "../src/lib/square-layout";
import {compareWorkspaceDirectory, workspaceCatalogReadbackSource} from "../src/lib/workspace-catalog-readback";
import {inVideoWorkspace,rankInVideoWorkspace} from "../src/commerce/server/workspace-video-placement";

const route="/api/admin/square-layout";
assert.deepEqual(adminRequirementForRequest(route,"GET"),{permission:"agents.view",requireStepUp:false,operation:"square_layout_view"});
assert.deepEqual(adminRequirementForRequest(route,"PUT"),{permission:"agents.manage",requireStepUp:true,operation:"square_layout_publish"});
assert.equal(adminRequirementForRequest(route+"/other","GET")?.requireStepUp,true);
assert.equal(adminRequirementForRequest(route,"DELETE")?.requireStepUp,true);

const entries=["a","b","c"].map(id=>({id,categoryKey:COPY}));
const layout=initialSquareLayout(entries);
const allowed=new Set(entries.map(e=>e.id));
const from=COPY+"::main";
layout.tabs.push({key:"sq-client",label:"定制栏目",sections:[{key:"tips",label:"技巧",ids:[]}]});
layout.tracks.push({key:"sq-path",label:"定制赛道",sections:[{key:"one",label:"第一步",ids:[]}]});
const to="sq-client::tips";
assert(placeCard(layout,"a",from,to));
assert(placeCard(layout,"a",to,"sq-path::one"));
assert(!placeCard(layout,"a",from,to));
assert(!placeCard(layout,"b",from,"invalid"));
assert.equal(layoutError(layout,allowed),"");
moveItem(layout.order,1,0);
const front=buildSquareCatalog(entries,layout);
assert.equal(front.priority("b",""),0);
assert.equal(front.select(to,false)?.rank.get("a"),0);
assert.equal(front.select("sq-path",false)?.rank.get("a"),0);
assert(!front.select(from,false)?.rank.has("a"));
const limited=buildSquareCatalog(entries.slice(1),layout);
assert.equal(limited.select("sq-path",false),undefined);
assert.equal(limited.select(to,false),undefined);
const visible=new Set(["b","c"]);
assert.deepEqual(retainUnavailable(projectSquareLayout(layout,visible,true),layout,visible),layout);
findSection(layout,to)!.ids=[];
assert.deepEqual(unassignedIds(layout),["a"]);
assert(layoutError(layout,allowed));
findSection(layout,to)!.ids=["a","outside"];
assert(layoutError(layout,allowed));

// A track is an independent reference even when the caller requests a move.
const dynamic=initialSquareLayout(entries);
const original=structuredClone(dynamic.tabs);
assert.equal(dynamic.tracks.length,0);
dynamic.tracks.push({key:"sq-path",label:"宠物赛道",sections:[{key:"one",label:"宠物赛道",ids:[]}]});
const path=dynamic.tracks[0].key+"::"+dynamic.tracks[0].sections[0].key;
assert(placeCard(dynamic,"a",from,path));
assert.deepEqual(dynamic.tabs,original);
assert.equal(layoutError(dynamic,allowed),"");
assert(!placeCard(dynamic,"a",from,path));
const live=buildSquareCatalog(entries,dynamic);
assert(live.select(path,false)?.rank.has("a"));
assert(live.select(from,false)?.rank.has("a"));
assert.equal(live.main.get("a"),COPY);
const index=squareAdminIndex(dynamic,entries);
assert.deepEqual(index.labels.get("a"),["文案创作","宠物赛道"]);
assert(index.search.get("a")?.includes("宠物赛道"));
assert.equal(index.filters.find(t=>t.track)?.ids.length,1);
assert.deepEqual(dynamic.order,["a","b","c"]);

const general={source:"main" as const,commercePlacements:{generation:2}};
const remix={source:"main" as const,commercePlacements:{remix:1}};
const shared={source:"main" as const,commercePlacements:{generation:1,remix:2}};
assert(!inVideoWorkspace(general,"remix") && !inVideoWorkspace(remix,"generation"));
for(const lane of ["generation","remix"] as const){
  const selected=[general,remix,shared].filter(m=>inVideoWorkspace(m,lane)).sort((a,b)=>rankInVideoWorkspace(a,lane)-rankInVideoWorkspace(b,lane));
  assert.deepEqual(selected,lane==="generation"?[shared,general]:[remix,shared]);
}
for(const k of ["commerce-generation-video","commerce-video","video-page","storyboard-image","storyboard-video"])
  assert(workspaceCatalogReadbackSource(k));
const assigned=["a","b","c"].map((publicId,i)=>({publicId,name:publicId,assigned:true,visibleNow:true,order:i}));
const rows=assigned.map(m=>({id:m.publicId,displayName:m.name,variantLabel:"",selectable:true}));
assert(compareWorkspaceDirectory(assigned,rows).ok);
assert(!compareWorkspaceDirectory(assigned,[...rows].reverse()).ok);
assert(!compareWorkspaceDirectory(assigned,[...rows,rows[0]]).ok);
assert(!compareWorkspaceDirectory(assigned,rows.slice(1)).ok);
assert(!compareWorkspaceDirectory(assigned,[...rows,{...rows[0],id:"extra"}]).ok);
console.log("PASS square layout, placement isolation, workspace directory reconciliation");
