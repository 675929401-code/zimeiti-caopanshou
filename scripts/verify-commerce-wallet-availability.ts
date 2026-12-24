import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

function isolated<T>(file:string,deps:Record<string,unknown>,globals:Record<string,unknown>={}){
 const output={} as T;
 const js=ts.transpileModule(readFileSync(file,'utf8'),{fileName:file,compilerOptions:{
   target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,
 }}).outputText;
 runInNewContext(js,{...globals,exports:output,require:(name:string)=>{
   assert(Object.hasOwn(deps,name),'Unexpected dependency: '+name);return deps[name];
 }},{filename:file});
 return output;
}
const owner='fixture';
let heldCents=600,error=false,queries=0;
const db={rpc(name:string,input:{p_actor:string}){
 assert.equal(name,'read_generation_cash_v1');assert.equal(input.p_actor,owner);queries++;
 return {data:{cashCents:614,heldCents},error};
}};
const ledger=isolated<typeof import('../src/lib/available-cash-for-charge')>('src/lib/available-cash-for-charge.ts',{
 '@/storage/database/supabase-client':{getSupabaseAdminClient:()=>db},
});
let authenticated=true,authorized=true;
const route=isolated<typeof import('../src/app/api/commerce/wallet/route')>('src/app/api/commerce/wallet/route.ts',{
 '../../../../commerce/server/auth':{requireIdentity:()=>{if(!authenticated)throw Error('auth');return {mainUserId:owner};}},
 '../../../../commerce/server/main-account-access':{authorizeCurrentCommerceIdentity:(value:unknown)=>{if(!authorized)throw Error('auth');return value;}},
 '../../../../commerce/server/http':{json:(body:unknown,status=200)=>Response.json(body,{status}),errorResponse:()=>Response.json({}, {status:401})},
 '@/lib/available-cash-for-charge':ledger,
});
const cash={userId:owner,cashCents:614,heldCents:600,availableCents:14};
const request=new Request('https://example.invalid/api/commerce/wallet?user_id=other');
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));

async function test(){
 authenticated=false;assert.equal((await route.GET(request)).status,401);
 authenticated=true;authorized=false;assert.equal((await route.GET(request)).status,401);assert.equal(queries,0);
 authorized=true;
 assert.deepEqual(await (await route.GET(request)).json(),cash);assert.equal(queries,1);
 assert.equal(await ledger.availableCashForCharge(owner),14);
 heldCents=750;
 assert.deepEqual(await (await route.GET(request)).json(),{...cash,heldCents:750,availableCents:0});
 heldCents=0;assert.equal(await ledger.availableCashForCharge(owner),614);
 heldCents=-10;await assert.rejects(()=>ledger.availableCashForCharge(owner),/在途预留/);
 heldCents=600;
 error=true;assert.equal((await route.GET(request)).status,503);
 await assert.rejects(()=>ledger.availableCashForCharge(owner),/在途预留/);error=false;

 // Simulate hook commits, session changes and delayed responses without a browser or a live wallet.
 const state:unknown[]=[],effects=new Map<number,{key:unknown;cleanup?:()=>void}>();
 let cursor=0,account=owner,requests=0,invalidated:((id:string)=>void)|undefined;
 const respond:((response:Response)=>void)[]=[];
 const ui=isolated<typeof import('../src/commerce/components/commerce-agent/commerce-wallet')>('src/commerce/components/commerce-agent/commerce-wallet.tsx',{
   react:{useState:()=>{const i=cursor++;return [state[i],(v:unknown)=>{state[i]=v;}];},
     useEffect:(install:()=>undefined|(()=>void),[key]:unknown[])=>{
       const i=cursor++,prior=effects.get(i);if(prior?.key===key)return;
       prior?.cleanup?.();effects.set(i,{key,cleanup:install()});
     }},
   'react/jsx-runtime':{},
   '@/lib/payment-wallet-client':{subscribePaymentWallet:(fn:typeof invalidated)=>{invalidated=fn;return ()=>{invalidated=undefined;};}},
 },{window:{addEventListener(){},removeEventListener(){}},localStorage:{getItem:()=>JSON.stringify({id:account})},AbortSignal,
   fetch:(url:string,init:RequestInit)=>{
     assert.equal(url,'/api/commerce/wallet');assert.equal(init.cache,'no-store');assert.equal(init.credentials,'same-origin');
     assert.equal(init.method,undefined);requests++;
     return new Promise<Response>(resolve=>respond.push(resolve));
   }});
 const render=(id='quote',amount=2)=>{cursor=0;return ui.useCommerceQuoteCash(id,amount);};
 const response=async(value:unknown,status=200)=>{respond.shift()!(Response.json(value,{status}));await flush();};
 assert.equal(render('free',0).blocked,false);assert.equal(requests,0);
 assert.equal(render().checking,true);assert.equal(render().blocked,true);
 await response(cash);const low=render();
 assert.equal(low.insufficient,true);assert.match(low.notice,/现金余额 ¥6\.14.*在途预留 ¥6\.00.*新单可用 ¥0\.14.*还差 ¥1\.86/);
 assert.equal(ui.cashQuoteNotice(cash,.14).insufficient,false);
 assert.equal(ui.estimateCashHint(cash,.14),'');
 assert.match(ui.estimateCashHint(cash,.25),/新单可用 ¥0\.14，按预估还差 ¥0\.11。可等在途/);
 assert.match(ui.estimateCashHint({...cash,heldCents:0,availableCents:9},3),/还差 ¥2\.91。可调整设置/);
 assert.equal(ui.estimateCashHint(null,3),'');
 assert.equal(ui.estimateCashHint(cash,NaN),'');
 assert.equal(ui.estimateCashHint(cash,undefined),'');
 assert.equal(ui.validCommerceCash({...cash,availableCents:614}),false);
 low.refresh();invalidated?.(owner);
 await response(cash);assert.equal(render().checking,true);
 await response({...cash,heldCents:0,availableCents:614});
 const ready=render();assert.equal(ready.blocked,false);assert.equal(ready.cash?.availableCents,614);
 ready.markAttempt();assert.equal(render().notice,'');assert.equal(render().blocked,false);
 assert.equal(render('next').checking,true);await response({},503);
 assert.equal(render('next').insufficient,false);assert.match(render('next').notice,/无法核实/);
 const next=render('next');next.refresh();account='switched';await response(cash);
 assert.equal(render('next').cash,null);assert.equal(render('next').blocked,false);
 assert.equal(requests,5);
 for(const item of effects.values())item.cleanup?.();
 console.log('PASS 可用现金、在途预留、在途超过现金、结算去重、跨页过滤、到账刷新、请求乱序、换号隔离、原单恢复、异常降级，零写库零外部请求');
}
test().catch(error=>{console.error(error);process.exitCode=1;});
