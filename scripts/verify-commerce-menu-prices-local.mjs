import assert from 'node:assert/strict';
import fs from 'node:fs';
export async function main(){
 const base=process.env.LOCAL_NAV_ORIGIN;
 assert.equal(base,'http://127.0.0.1:5000');
 const version=await fetch(base+'/api/version',{redirect:'error'}).then(r=>r.json());
 assert.ok(version.buildId&&version.buildId===fs.readFileSync('.next/BUILD_ID','utf8').trim());
 const path='.codex-evidence/menu-'+version.buildId;
 fs.mkdirSync(path,{recursive:true});
 const session=await fetch(base+'/api/commerce/session',{headers:{Authorization:'Bearer '+process.env.LOCAL_NAV_ADMIN_TOKEN},redirect:'error'});
 assert.ok(session.ok);
 const cookie=session.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
 assert.ok(cookie);
 const data={};
 for(const [kind,operationId,ref] of [['agent','director.default-director',0],['agent','director.ecommerce-spoken-selling',0],['agent','agent.chat',0],['image','image.default',0],['image','image.white-background',1],['video','video.generate',0]]){
  const url=new URL('/api/commerce/models',base);url.search=new URLSearchParams({kind,operationId,referenceImages:ref,...(kind==='video'?{resolution:'720p'}:{})});
  const r=await fetch(url,{redirect:'error',headers:{cookie:cookie+'; auth_token='+process.env.LOCAL_NAV_ADMIN_TOKEN,Authorization:'Bearer '+process.env.LOCAL_NAV_ADMIN_TOKEN}});
  assert.ok(r.ok,operationId+' '+r.status);
  const {models=[],userSelectable,releaseVersion,defaultCompatibleModelId}=await r.json();
  const list=models.filter(m=>m.generationReady&&m.modeCompatible).map(m=>({id:m.id,name:m.displayName,price:m.memberPrice,select:m.selectionAvailable,default:defaultCompatibleModelId===m.id}));
  data[operationId]={status:r.status,userSelectable,releaseVersion,list};
  console.log(operationId,r.status,userSelectable,releaseVersion,list.length,list.filter(m=>m.select||m.default).sort((a,b)=>parseFloat(a.price.replace(/[^0-9.]/g,''))-parseFloat(b.price.replace(/[^0-9.]/g,''))).slice(0,4).map(m=>m.name+' '+m.price+(m.default?' *':'')).join(', '));
 }
 fs.writeFileSync(path+'/prices.json',JSON.stringify(data,null,2));
}
