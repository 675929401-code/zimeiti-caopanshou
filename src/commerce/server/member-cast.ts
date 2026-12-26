import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {readFileSync,statSync} from 'node:fs';
import path from 'node:path';
import {characterGroups} from '../shared/character-profile';
import {deterministicAssetId,publicAsset,materializeAssets,readAsset,type Asset} from './assets';
import {runtimeDir,remove} from './store';
import legacyVoiceDigests from './cast-legacy-voice-digests.json';

type Digest={sha256:string;size:number};
export type CastRecord=Digest & {code:string;categories:string[];faceCategory?:string;preview:Digest;voice:Digest;width:number;height:number};
const folder=()=>path.join(runtimeDir(),'member-cast','v2');
const validDigest=(d:Digest)=>d&&/^[a-f0-9]{64}$/.test(d.sha256)&&Number.isSafeInteger(d.size)&&d.size>0;
const photoKey=(row:CastRecord)=>'commerce-cast:v2:'+row.code+':'+row.sha256;
const voiceKey=(row:CastRecord)=>'commerce-cast-voice:v2:'+row.code+':'+row.sha256+':'+row.voice.sha256;

// Serve only reviewed entries from this installation's catalogue, never user uploads.
export function castRecords():CastRecord[]{
  let raw:string;
  try{raw=readFileSync(path.join(folder(),'manifest.json'),'utf8');}
  catch(err){if((err as NodeJS.ErrnoException).code==='ENOENT')return [];throw err;}
  const catalog=JSON.parse(raw) as {version:number;portraits:CastRecord[]};
  const seen=new Set<string>();
  if(catalog.version!==2||!Array.isArray(catalog.portraits))throw Error('角色库目录不可用');
  for(const row of catalog.portraits){
    if(!/^\d{3}$/.test(row.code)||seen.has(row.code)||!validDigest(row)||!validDigest(row.preview)||!validDigest(row.voice)
      ||!Number.isSafeInteger(row.width)||!Number.isSafeInteger(row.height)||row.width<720||row.height<960||
      (row.faceCategory!==undefined&&row.faceCategory!=='儿童')||!Array.isArray(row.categories)||row.categories.some(c=>!characterGroups.some(g=>g===c)))throw Error('角色素材校验失败');
    seen.add(row.code);
  }
  return catalog.portraits;
}
function findPortrait(code:unknown){
  const row=castRecords().find(item=>item.code===code);
  if(!row)throw Error('请选择库中有效的角色');
  return row;
}
function info(owner:string,r:CastRecord,date=0){
  const id=deterministicAssetId(owner,photoKey(r));
  return {id,castCode:r.code,categories:r.categories,faceCategory:r.faceCategory,name:r.code+'.webp',type:'image/webp',size:r.size,sha256:r.sha256,
    url:'/api/commerce/cast?portrait='+r.code+'&v='+r.sha256.slice(0,16),source:'catalogue',createdAt:date,width:r.width,height:r.height,
    previewUrl:'/api/commerce/cast?preview='+r.code+'&v='+r.preview.sha256.slice(0,16),
    voice:{id:deterministicAssetId(owner,voiceKey(r)),name:r.code+' · 参考音.wav',type:'audio/wav',size:r.voice.size,sha256:r.voice.sha256}};
}
export function memberCast(owner:string){
  const rows=castRecords();
  if(!rows.length)return [];
  const installed=Math.floor(statSync(path.join(folder(),'manifest.json')).mtimeMs);
  return rows.map(row=>info(owner,row,installed));
}
async function readVerified(row:CastRecord,ext:'webp'|'mp4'|'wav'){
  const expected=ext==='webp'?row:ext==='mp4'?row.preview:row.voice;
  const bytes=await readFile(path.join(folder(),row.code+'.'+ext));
  if(bytes.length!==expected.size||createHash('sha256').update(bytes).digest('hex')!==expected.sha256)throw Error('角色素材已更新或不完整，请重新选择');
  return bytes;
}
export async function readPortrait(code:unknown){
  const portrait=findPortrait(code);
  return {portrait,bytes:await readVerified(portrait,'webp')};
}
export async function readCastPreview(code:unknown){
  const row=findPortrait(code);
  return {sha256:row.preview.sha256,bytes:await readVerified(row,'mp4')};
}
export async function importCastSelection(owner:string,code:unknown,expected:unknown,withVoice:boolean,voiceHash:unknown){
  const row=findPortrait(code);
  if(row.sha256!==expected||withVoice&&row.voice.sha256!==voiceHash)throw Error('角色已更新，请重新选择');
  const meta=info(owner,row);
  const [image,audio]=await Promise.all([readVerified(row,'webp'),withVoice?readVerified(row,'wav'):undefined]);
  const createdAt=Date.now();
  const make=(item:typeof meta.voice,idempotencyKey:string):Asset=>({
    owner,id:item.id,name:item.name,type:item.type,size:item.size,sha256:item.sha256,createdAt,source:'upload',idempotencyKey
  });
  const specs=[{asset:make(meta,photoKey(row)),bytes:image}];
  if(audio)specs.push({asset:make(meta.voice,voiceKey(row)),bytes:audio});
  // Both files are verified before a single transaction makes them selectable.
  return materializeAssets(owner,specs,tx=>{
    tx.commit();
    for(const item of specs)remove('pending-asset-deletions',item.asset.id,owner);
    const asset=publicAsset(readAsset(meta.id,owner)!);
    return audio?{asset,voice:publicAsset(readAsset(meta.voice.id,owner)!)}:{asset,voice:undefined};
  });
}
export async function importMemberPortrait(owner:string,code:unknown){
  const row=findPortrait(code);
  return (await importCastSelection(owner,code,row.sha256,false,undefined)).asset;
}
type CastFile=Pick<Asset,'id'|'type'> & Partial<Pick<Asset,'sha256'|'owner'|'collection'|'characterProfile'>>;

// A private role is a member-owned profile. Check the actual persisted front
// and voice against this request, never an arbitrary pairing sent by a client.
export function privateVoicePairs(owner:string,refs:readonly CastFile[],labels:readonly string[]){
  const pairs=new Map<number,number>();
  const conflicts=new Set<number>();
  for(const [i,picture] of refs.entries()){
    const profile=picture.characterProfile;
    if(!profile?.consentAt||!profile.audioId||picture.collection!=='roles'||picture.owner!==owner||
       profile.images[0]!==picture.id||!picture.type.startsWith('image/')||!labels[i]?.startsWith('@角色'))continue;
    const j=refs.findIndex(r=>r.id===profile.audioId&&r.owner===owner&&r.type.startsWith('audio/'));
    if(j<0||!labels[j]?.startsWith('@声音'))continue;
    if(pairs.has(j))conflicts.add(j);
    pairs.set(j,i);
  }
  for(const j of conflicts)pairs.delete(j);
  return pairs;
}

// Pair an explicitly attached sound by owner, digest and stable ID, independent of UI order.
export function castVoiceLinks(owner:string,refs:readonly CastFile[],labels:readonly string[],native?:readonly string[]){
  const links=new Map<number,string>();
  if(!labels.some(tag=>tag.startsWith('@角色'))||!labels.some(tag=>tag.startsWith('@声音')))return links;
  const index=new Map(refs.map((r,i)=>[r.id,i]));
  function add(photo:string,sha:string,voice:string,digest:string){
    const i=index.get(deterministicAssetId(owner,photo)),j=index.get(deterministicAssetId(owner,voice));
    if(i===undefined||j===undefined||!labels[i]?.startsWith('@角色')||!labels[j]?.startsWith('@声音'))return;
    if(!refs[i].type.startsWith('image/')||!refs[j].type.startsWith('audio/')||refs[i].sha256!==sha||refs[j].sha256!==digest)return;
    links.set(j,(native?.[i]||labels[i])+' 的音色参考，服从用户指定的声音用途，不照搬试听台词');
  }
  for(const row of castRecords())add(photoKey(row),row.sha256,voiceKey(row),row.voice.sha256);
  for(const [sha,{code,voice}] of Object.entries(legacyVoiceDigests))
    add('commerce-cast:v1:'+code+':'+sha,sha,'commerce-cast-voice:v1:'+code+':'+sha+':'+voice,voice);
  for(const [j,i] of privateVoicePairs(owner,refs,labels))
    links.set(j,(native?.[i]||labels[i])+' 的音色参考，服从用户指定的声音用途，不照搬试听台词');
  return links;
}
