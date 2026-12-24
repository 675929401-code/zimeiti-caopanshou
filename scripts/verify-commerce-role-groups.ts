// A private temporary store, no provider and no user media.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {characterGroups} from '../src/commerce/shared/character-profile';

async function verify(){
 process.env.COMMERCE_DATA_DIR=mkdtempSync(path.join(tmpdir(),'commerce-roles-'));
 process.env.SHARED_CONFIGURATION_ENABLED='0';
 globalThis.fetch=async()=>{throw Error('network forbidden');};
 const {put}=await import('../src/commerce/server/store');
 const {queryAssetLibrary,updateLibraryAssets}=await import('../src/commerce/server/asset-library');
 const {readAsset}=await import('../src/commerce/server/assets');
 const owner=randomUUID(),other=randomUUID(),id=randomUUID(),plain=randomUUID();
 const record={id,owner,name:'角色图.png',type:'image/png',size:8,sha256:'0'.repeat(64),source:'upload',createdAt:Date.now(),collection:'roles'};
 const profile={images:[id,null,null,null,null,null],audioId:null,videoId:null,consentAt:Date.now()};
 put('assets',id,owner,{...record,characterProfile:profile});
 put('assets',plain,owner,{...record,id:plain});
 const list=(group:string,user=owner)=>queryAssetLibrary(user,new URLSearchParams({collection:'roles',roleGroup:group,kinds:'image'}));
 let previous='';
 for(const group of characterGroups){
   await updateLibraryAssets(owner,{ids:[id],roleGroup:group});
   assert.equal(list(group).total,1);
   assert.equal(list(group).assets[0].id,id);
   assert.equal(list(group,other).total,0);
   assert.deepEqual(readAsset(id,owner)?.characterProfile,{...profile,group});
   if(previous)assert.equal(list(previous).total,0);
   previous=group;
 }
 await assert.rejects(updateLibraryAssets(other,{ids:[id],roleGroup:''}));
 await assert.rejects(updateLibraryAssets(owner,{ids:[id,plain],roleGroup:''}));
 assert.equal(list(previous).total,1);
 assert.throws(()=>list('invalid'));
 await assert.rejects(updateLibraryAssets(owner,{ids:[id],roleGroup:'invalid'}));
 await updateLibraryAssets(owner,{ids:[id],roleGroup:''});
 assert.equal(list(previous).total,0);
 assert.deepEqual(readAsset(id,owner)?.characterProfile,profile);
 assert.equal(list('').total,2);
 console.log(JSON.stringify({groups:characterGroups.length,access:'owner',verified:true,network:0}));
}
void verify().catch(e=>{console.error(e);process.exitCode=1;});
