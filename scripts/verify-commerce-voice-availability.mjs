import assert from 'node:assert/strict';
import {chromium} from 'playwright';
export async function main(){
 const origin=process.env.LOCAL_NAV_ORIGIN,token=process.env.R267_CUSTOMER_TOKEN||process.env.LOCAL_NAV_ADMIN_TOKEN;
 const user=process.env.R267_CUSTOMER_TOKEN?JSON.parse(process.env.LOCAL_NAV_READONLY_CUSTOMER):JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
 assert.equal(origin,'http://127.0.0.1:5000');assert.ok(token&&user);
 const browser=await chromium.launch({headless:true});
 try{
  const ctx=await browser.newContext({serviceWorkers:'block'});
  await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({token,user})=>{
    if(location.origin!=='http://127.0.0.1:5000')return;
    localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
  },{token,user});
  await ctx.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const p=await ctx.newPage();
  const pending=p.waitForResponse(r=>r.url()===origin+'/api/voice/advanced-capabilities',{timeout:26000}).then(async r=>({status:r.status(),models:(await r.json()).data?.modelIds})).catch(()=>null);
  await p.goto(origin+'/voice-studio/workspace',{waitUntil:'domcontentloaded'});
  const result=await pending;
  console.log({role:user.role,pathname:new URL(p.url()).pathname,result});
  assert.ok(result&&Array.isArray(result.models));
 }finally{await browser.close();}
}
