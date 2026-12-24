import {characterGroup} from '../shared/character-profile';
import {db,get,put,remove,transaction} from './store';
import {mutateAssets,publicAsset,readAsset,type Asset} from './assets';
import {assetGroup,assetGroups} from './asset-groups';

export type AssetFolder={id:string;name:string;createdAt:number};
export type LibraryAsset=Asset&{folderId?:string;collection?:'assets'|'roles'};
const nameValue=(value:unknown)=>{if(typeof value!=='string'||!value.trim()||value.trim().length>80)throw Error('名称须为 1–80 个字符');return value.trim();};
export function assetFolders(owner:string){return db().prepare("SELECT value FROM records WHERE bucket='asset-folders' AND owner=? ORDER BY updated DESC,id DESC").all(owner).map(row=>JSON.parse(String(row.value)) as AssetFolder);}
export function saveAssetFolder(owner:string,input:{id?:string;name:unknown}){return transaction(()=>{const name=nameValue(input.name);if(input.id&&!get('asset-folders',input.id,owner))throw Error('文件夹不存在');if(assetFolders(owner).some(f=>f.id!==input.id&&f.name.toLocaleLowerCase()===name.toLocaleLowerCase()))throw Error('已有同名文件夹');const folder={id:input.id||crypto.randomUUID(),name,createdAt:input.id?get<AssetFolder>('asset-folders',input.id,owner)!.createdAt:Date.now()};put('asset-folders',folder.id,owner,folder);return folder;});}
export function deleteAssetFolder(owner:string,id:string){return transaction(()=>{if(!get('asset-folders',id,owner))throw Error('文件夹不存在');const occupied=db().prepare("SELECT id FROM records WHERE bucket='assets' AND owner=? AND json_extract(value,'$.folderId')=? LIMIT 1").get(owner,id);if(occupied)throw Error('请先移出文件夹中的素材，再删除空文件夹');remove('asset-folders',id,owner);});}
export const publicLibraryAsset=(asset:LibraryAsset)=>publicAsset(asset);
// Public cast is materialized per owner so a historical reference remains
// readable. Materialization is not an upload. Apply this before pagination,
// search and facet counts, while preserving explicitly filed member items.
const libraryRow=`(
  (coalesce(json_extract(value,'$.idempotencyKey'),'') NOT GLOB 'commerce-cast:v[12]:*'
   AND coalesce(json_extract(value,'$.idempotencyKey'),'') NOT GLOB 'commerce-cast-voice:v[12]:*')
  OR json_extract(value,'$.collection') IN ('assets','roles')
  OR json_extract(value,'$.characterProfile.consentAt')>0
  OR json_extract(value,'$.folderId') IS NOT NULL
  OR json_extract(value,'$.assetGroupId') IS NOT NULL
  OR EXISTS(SELECT 1 FROM records g,json_each(g.value,'$.assetIds') m
    WHERE g.bucket='asset-groups' AND g.owner=records.owner AND m.value=records.id)
)`;
const activeAsset="NOT EXISTS (SELECT 1 FROM records q WHERE q.bucket='pending-asset-deletions' AND q.owner=records.owner AND q.id=records.id)";

export function personalAssets(owner:string){
 return db().prepare(`SELECT value FROM records WHERE bucket='assets' AND owner=? AND ${activeAsset}
   AND ${libraryRow} ORDER BY updated DESC LIMIT 500`).all(owner).map(row=>JSON.parse(String(row.value)) as Asset);
}
export function queryAssetLibrary(owner:string,params:URLSearchParams){
 const clauses=["bucket='assets'",'owner=?',activeAsset];const args:unknown[]=[owner];
 // Lookup by ID is the recovery path for saved drafts and bound scripts.
 if(!params.has('ids')&&(!params.get('collection')||params.get('collection')==='assets'))clauses.push(libraryRow);
 if(params.has('ids')){const ids=[...new Set((params.get('ids')||'').split(','))];if(!ids.length||ids.length>100||ids.some(id=>!id||id.length>100))throw Error('素材 ID 列表无效');clauses.push('id IN ('+ids.map(()=>'?').join(',')+')');args.push(...ids);}
 const collection=params.get('collection');if(collection==='roles'){clauses.push("json_extract(value,'$.collection')='roles'");if(params.get('profiles')==='1')clauses.push("json_extract(value,'$.characterProfile.consentAt')>0");}else if(collection==='faces'){
   // Reference images must belong to this member and a consented role profile.
   clauses.push(`json_extract(value,'$.type') LIKE 'image/%' AND id IN (
     SELECT photo.value FROM records AS profile, json_each(profile.value,'$.characterProfile.images') AS photo
     WHERE profile.bucket='assets' AND NOT EXISTS (SELECT 1 FROM records q WHERE q.bucket='pending-asset-deletions' AND q.owner=profile.owner AND q.id=profile.id) AND profile.owner=? AND json_extract(profile.value,'$.collection')='roles'
       AND json_extract(profile.value,'$.characterProfile.consentAt')>0 AND photo.type='text'
   )`);
   args.push(owner);
 }else if(collection&&collection!=='assets')throw Error('素材库类型无效');
 const group=characterGroup(params.get('roleGroup')??undefined);
 if(group){
  if(collection!=='roles')throw Error('仅角色库支持角色分类');
  clauses.push("json_extract(value,'$.characterProfile.consentAt')>0","json_extract(value,'$.characterProfile.group')=?");
  args.push(group);
 }
 const folder=params.get('folder');if(folder==='ungrouped'){clauses.push("COALESCE(json_extract(value,'$.folderId'),'')=''");}else if(folder){if(!get('asset-folders',folder,owner))throw Error('文件夹不存在');clauses.push("json_extract(value,'$.folderId')=?");args.push(folder);}
 const groupId=params.get('groupId');
 if(groupId){
   if(folder||collection!=='assets'||!assetGroup(groupId,owner))throw Error('资产库不存在，请重新选择');
   clauses.push(`id IN (SELECT member.value FROM records AS library, json_each(library.value,'$.assetIds') AS member
     WHERE library.bucket='asset-groups' AND library.owner=? AND library.id=? AND member.type='text')`);
   args.push(owner,groupId);
 }
 const kinds=params.get('kinds')?.split(',').filter(Boolean)||[];if(kinds.some(kind=>!['image','video','audio'].includes(kind)))throw Error('素材类型无效');if(kinds.length){clauses.push('('+kinds.map(()=>"json_extract(value,'$.type') LIKE ?").join(' OR ')+')');args.push(...kinds.map(kind=>kind+'/%'));}
 // Source chips count only this account's matching media. Job attribution must
 // match both owner and ID. Unknown legacy imports remain under 全部资产.
 const navigation=params.get('navigation')==='1'&&collection==='assets';
 const origin=`CASE WHEN json_extract(value,'$.source')='upload' THEN 'upload'
   ELSE COALESCE((SELECT json_extract(j.value,'$.input.kind') FROM records j
   WHERE j.bucket='jobs' AND j.owner=records.owner AND j.id=json_extract(records.value,'$.jobId') LIMIT 1),'other') END`;
 const originCounts:Record<string,number>={all:0};
 if(navigation){
   const groups=db().prepare(`SELECT ${origin} AS channel,count(*) AS n FROM records WHERE ${clauses.join(' AND ')} GROUP BY channel`).all(...args);
   for(const row of groups){const name=String(row.channel),n=Number(row.n);originCounts.all+=n;if(['upload','image','video','agent'].includes(name))originCounts[name]=n;}
 }
 const query=(params.get('q')||'').trim();if(query.length>160)throw Error('搜索词过长');if(query){clauses.push("instr(lower(json_extract(value,'$.name')),lower(?))>0");args.push(query);}
 const source=params.get('source');if(source&&source!=='all'){if(navigation&&['image','video','agent'].includes(source)){clauses.push('('+origin+')=?');args.push(source);}else{if(!['upload','generated'].includes(source))throw Error('素材来源无效');clauses.push("json_extract(value,'$.source')=?");args.push(source);}}
 const limit=Number(params.get('limit')||30),offset=Number(params.get('offset')||0);if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0)throw Error('分页参数无效');
 const where=clauses.join(' AND ');const total=Number(db().prepare(`SELECT count(*) AS total FROM records WHERE ${where}`).get(...args)?.total||0);
 const rows=db().prepare(`SELECT value FROM records WHERE ${where} ORDER BY json_extract(value,'$.createdAt') DESC,id DESC LIMIT ? OFFSET ?`).all(...args,limit,offset);
 const groups=navigation?assetGroups(owner).map(({id,name,kind})=>({id,name,kind})):undefined;
 const results=rows.map(row=>{
   const asset=JSON.parse(String(row.value)) as LibraryAsset;
   const item=publicLibraryAsset(asset);
   // Only an explicit role selection carries a voice. Never attach it to an ordinary photo.
   const profile=collection==='roles'&&asset.characterProfile;
   if(!profile||!profile.consentAt||profile.images[0]!==asset.id||!profile.audioId)return item;
   const voice=readAsset(profile.audioId,owner);
   if(!voice?.type.startsWith('audio/')||db().prepare("SELECT 1 FROM records WHERE bucket='pending-asset-deletions' AND id=? AND owner=?").get(voice.id,owner))return {...item,voiceUnavailable:true};
   return {...item,characterVoice:publicAsset(voice)};
 });
 return {...(navigation?{originCounts,groups}:{}),assets:results,folders:assetFolders(owner),total,nextOffset:offset+rows.length<total?offset+rows.length:null};
}
export async function updateLibraryAssets(owner:string,input:{ids:unknown;folderId?:unknown;collection?:unknown;name?:unknown;roleGroup?:unknown}){
 if(!Array.isArray(input.ids)||!input.ids.length||input.ids.length>100||input.ids.some(id=>typeof id!=='string'))throw Error('请选择 1–100 个素材');
 const ids=[...new Set(input.ids)] as string[];const hasFolder=Object.hasOwn(input,'folderId');if(hasFolder&&input.folderId!==null&&(typeof input.folderId!=='string'||!get('asset-folders',input.folderId,owner)))throw Error('文件夹不存在');
 if(input.collection!==undefined&&!['assets','roles'].includes(String(input.collection)))throw Error('素材库类型无效');if(input.name!==undefined&&ids.length!==1)throw Error('请逐个重命名素材');const name=input.name===undefined?undefined:nameValue(input.name);
 const roleGroup=characterGroup(input.roleGroup);
 const assertTarget=()=>{if(hasFolder&&input.folderId!==null&&(typeof input.folderId!=='string'||!get('asset-folders',input.folderId,owner)))throw Error('文件夹不存在');};
 const items=await mutateAssets(owner,ids,current=>current.map(value=>{const item=value as LibraryAsset;if(input.collection==='roles'&&!item.type.startsWith('image/'))throw Error('角色库只接受人物参考图片');const next:LibraryAsset={...item,...(name?{name}:{}),...(input.collection?{collection:input.collection as LibraryAsset['collection']}:{})};
 if(input.roleGroup!==undefined){
  if(!item.characterProfile?.consentAt||item.collection!=='roles'||next.collection!=='roles')throw Error('请选择已有授权档案的角色');
  next.characterProfile={...item.characterProfile,group:roleGroup};
 }
 if(name&&!next.collection&&/^commerce-cast(?:-voice)?:v[12]:/.test(item.idempotencyKey||''))next.collection='assets';
 if(hasFolder){if(input.folderId)next.folderId=String(input.folderId);else delete next.folderId;}return next;}),undefined,assertTarget);
 return items.map(item=>publicLibraryAsset(item as LibraryAsset));
}
