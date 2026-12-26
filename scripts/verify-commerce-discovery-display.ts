import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Run against an explicitly supplied read-only media catalog. Never open the live commerce store.
async function main(){
 const root=process.env.COMMERCE_TEST_ROOT;
 assert.ok(root&&path.isAbsolute(root)&&process.env.COMMERCE_DISCOVERY_CATALOG);
 process.env.COMMERCE_DATA_DIR=fs.mkdtempSync(path.join(root,'case-test-'));
 const {discoveryCatalog,discoveryHome,discoveryItem,discoveryMedia,setDiscoveryLiked,copyDiscoveryItem}=await import('../src/commerce/server/discovery');
 const {discoveryDisplayOverview,discoveryDisplayDetail,updateDiscoveryDisplay}=await import('../src/commerce/server/discovery-admin');
 const {DisplayConflict,InvalidPlacement}=await import('../src/commerce/server/discovery-display');
 const {db}=await import('../src/commerce/server/store');
 const raw=await discoveryCatalog();
 const before=JSON.stringify(raw);
 const owner=randomUUID(),other=randomUUID(),actor=randomUUID(),op=randomUUID();
 const initial=await discoveryDisplayOverview();
 assert.equal(initial.rows.length,Object.values(raw.order).flat().length);
 assert.deepEqual(initial.rows.filter(r=>r.issue).map(r=>r.title),[]);
 const previews=new Set<string>();
 for(const row of initial.rows){
   const detail=await discoveryDisplayDetail(row.id,initial.revision);
   for(const ref of detail.references)if(ref.kind==='image')previews.add(ref.url);
   if(row.kind==='canvas')assert.equal(detail.nodes,row.referenceCount);
   else {assert.ok(detail.prompt.trim());assert.equal(detail.references.length,row.referenceCount);}
 }
 for(const url of previews){
   const result=await discoveryMedia(path.posix.basename(url),true);
   assert.equal(result.mimeType,'image/webp');
   assert.equal(result.bytes.toString('ascii',8,12),'WEBP');
 }
 const item=initial.rows.find(row=>row.kind==='video'&&row.placement==='featured'&&row.referenceCount);
 assert.ok(item);
 await assert.rejects(discoveryMedia(path.posix.basename(item.preview),true),{code:'DISCOVERY_MEDIA_NOT_FOUND'});
 console.log('PASS',previews.size,'unique reference thumbnails');
 const {id}=item;
 const update=(revision:string,placement:string)=>updateDiscoveryDisplay(actor,{id,placement,revision});
 const hidden={revision:initial.revision,id,placement:'hidden'};
 await assert.rejects(updateDiscoveryDisplay(actor,{...hidden,extra:true}),InvalidPlacement);
 await assert.rejects(updateDiscoveryDisplay(actor,{...hidden,id:randomUUID()}),InvalidPlacement);
 await assert.rejects(updateDiscoveryDisplay('',hidden),InvalidPlacement);
 await assert.rejects(update(initial.revision,'delete'),InvalidPlacement);
 const unlisted=raw.items.find(i=>!raw.order[i.kind].includes(i.id));
 if(unlisted)await assert.rejects(updateDiscoveryDisplay(actor,{...hidden,id:unlisted.id,placement:'featured'}),InvalidPlacement);
 await setDiscoveryLiked(owner,id,true);
 const first=await copyDiscoveryItem(owner,id,op);
 assert.equal(first.kind,'video');
 await update(initial.revision,'listed');
 assert.ok(!(await discoveryHome(owner)).items.some(i=>i.id===id));
 assert.ok((await discoveryHome(owner,true)).likedIds.includes(id));
 assert.ok(!(await discoveryHome(other,true)).likedIds.includes(id));
 await assert.rejects(update(initial.revision,'featured'),DisplayConflict);
 const listed=await discoveryDisplayOverview();
 assert.equal(listed.rows.find(r=>r.id===id)?.placement,'listed');
 await update(listed.revision,'hidden');
 for(const compact of [false,true]){
   const shelf=await discoveryHome(owner,compact);
   assert.ok(!shelf.order.video.includes(id)&&!shelf.homeOrder?.video.includes(id));
   assert.ok(!shelf.items.some(i=>i.id===id)&&!shelf.likedIds.includes(id));
 }
 await assert.rejects(discoveryItem(id,other),{code:'DISCOVERY_NOT_FOUND'});
 await assert.rejects(setDiscoveryLiked(owner,id,false),{code:'DISCOVERY_NOT_FOUND'});
 await assert.rejects(copyDiscoveryItem(other,id,op),{code:'DISCOVERY_NOT_FOUND'});
 await assert.rejects(copyDiscoveryItem(owner,id,randomUUID()),{code:'DISCOVERY_NOT_FOUND'});
 assert.deepEqual(await copyDiscoveryItem(owner,id,op),first);
 const current=await discoveryDisplayOverview();
 await update(current.revision,'featured');
 assert.deepEqual((await discoveryHome(owner,true)).order,raw.order);
 assert.deepEqual((await discoveryHome(owner)).order,raw.homeOrder??raw.order);
 assert.equal((await discoveryItem(id,owner)).liked,true);
 assert.equal(JSON.stringify(raw),before);
 assert.deepEqual((await discoveryDisplayOverview()).rows,initial.rows);
 assert.equal(db().prepare("SELECT COUNT(*) n FROM records WHERE bucket='jobs'").get()?.n,0);
 console.log('PASS',initial.rows.length,'cases, reference checks, stale writes, display changes, saved drafts, isolation, restoration');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
