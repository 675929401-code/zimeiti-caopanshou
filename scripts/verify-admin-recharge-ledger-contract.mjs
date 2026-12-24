import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import {pathToFileURL} from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const modules = new Map();
const seen = [];
const tables = new Map();
const controls = { view: true, export: true, unlocked: true, fail: null };
const authRequests = [];
const day = "2026-11-24";
const snapshotAt = "2026-11-25T00:00:00.000Z";
const aliases = { credits: "credit_transactions", cash: "cash_transactions" };

function micros(value) {
  if (!value) return -Infinity;
  const extra = /\.(\d+)(?:Z|[+-])/u.exec(value)?.[1].padEnd(6,"0").slice(3,6) || "0";
  return Date.parse(value) * 1000 + Number(extra);
}

function query(table) {
  const filters = [];
  const ordering = [];
  const recharges = ["recharge","topup"];
  let max = Infinity;
  let skip = 0;
  let head = false;
  let count = false;
  const builder = {
    select(columns, settings = {}) { head = settings.head || false; count = settings.count === "exact"; return builder; },
    eq(key,value) { filters.push(row=>row[key] === value); return builder; },
    in(key,values) { filters.push(row=>values.includes(row[key])); return builder; },
    or(text) {
      if (table==="users" && text==="status.is.null,status.neq.deleted") filters.push(row=>row.status!=="deleted");
      else if (text.includes("transaction_type")) filters.push(row=>recharges.includes(row.type) || recharges.includes(row.transaction_type));
      else if (text.startsWith("created_at.is.null,created_at.lt.")) filters.push(row=>!row.created_at || micros(row.created_at) < micros(text.slice("created_at.is.null,created_at.lt.".length)));
      else throw new Error("Unexpected fixture OR");
      return builder;
    },
    gte(key,value) { seen.push({table,op:"gte",key,value}); filters.push(row=>row[key] && micros(row[key]) >= micros(value)); return builder; },
    lt(key,value) { seen.push({table,op:"lt",key,value}); filters.push(row=>row[key] && micros(row[key]) < micros(value)); return builder; },
    lte(key,value) { seen.push({table,op:"lte",key,value}); filters.push(row=>row[key] && micros(row[key]) <= micros(value)); return builder; },
    order(key,settings) { ordering.push({key,asc:settings.ascending}); return builder; },
    range(from,to) { skip=from;max=to-from+1;return builder; },
    limit(limit) { max=limit; return builder; },
    then(resolve) {
      if (controls.fail === table) return resolve({error:{code:"FIXTURE_SOURCE_UNAVAILABLE"},data:null,count:null});
      const matches = (tables.get(table) || []).filter(row=>filters.every(filter=>filter(row))).sort((a,b)=>{
        for (const {key,asc} of ordering) {
          const left = key==="created_at" ? micros(a[key]) : a[key];
          const right = key==="created_at" ? micros(b[key]) : b[key];
          if (left!==right) return (left<right ? -1 : 1) * (asc ? 1 : -1);
        }
        return 0;
      });
      const result = matches.slice(skip,skip+max);
      seen.push({table,head,offset:skip,limit:max,responseRows:head ? 0 : result.length});
      return resolve({ error:null, data:head ? null : result, count: count ? matches.length : undefined });
    },
  };
  return builder;
}

function load(filename) {
  if (modules.has(filename)) return modules.get(filename).exports;
  const code = ts.transpileModule(readFileSync(filename,"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText;
  const module = {exports:{}};
  modules.set(filename,module);
  const resolve = name => {
    if (name==="next/server") return {NextResponse:Response};
    if (name==="@/lib/auth") return {getTokenFromHeaders:()=>"synthetic"};
    if (name==="@/lib/admin-auth") return {verifyAdminToken:async()=>({role:"admin"})};
    if (name==="@/lib/server/admin-governance-authority") return {authorizeAdminCapability:async(_req,permission,options)=>{
      authRequests.push({permission,stepUp:options.requireStepUp});
      if ((permission==="billing.view" && !controls.view) || (permission==="billing.export" && !controls.export)) {
        return {ok:false,response:Response.json({error:"禁止读取"},{status:403})};
      }
      if (options.requireStepUp && !controls.unlocked) return {ok:false,response:Response.json({error:"需要解锁"},{status:403})};
      return {ok:true,actor:{userId:"synthetic-admin"}};
    }};
    if (name==="@/storage/database/supabase-client") return {getSupabaseAdminClient:()=>({from:query})};
    if (name.startsWith("@/")) return load("src/" + name.slice(2) + ".ts");
    return require(name);
  };
  const fixtureConsole = {
    ...console,
    error(...args) {
      if (controls.fail === "revenue_records" && args[0] === "[admin/revenue] read failed") return;
      console.error(...args);
    },
  };
  vm.runInThisContext("(function(require,module,exports,console){\n"+code+"\n})",{filename})(resolve,module,module.exports,fixtureConsole);
  return module.exports;
}
const before = load("src/app/api/admin/user-transactions/route.ts").GET;
const after = load("src/app/api/admin/reconciliation/recharges/route.ts").GET;
const consumption = load("src/app/api/admin/revenue/route.ts").GET;
const pure = load("src/lib/server/recharge-ledger.ts");

function fromWallet(wallet,id,created_at,overrides = {}) {
  return {id,user_id:"fixture-member",created_at,amount:wallet==="cash" ? "19.70" : "25",balance_after:"100.70",
    description:"合成充值 " + wallet + " " + id,type:wallet==="cash" ? "topup" : "recharge",users:{name:"合成旧会员"},wallet,...overrides};
}
for (const wallet of ["cash","credits"]) {
  const entries=Array.from({length:1_270},(_,index)=>fromWallet(wallet,"test-"+String(index).padStart(5,"0"),
    new Date(Date.parse("2026-11-24T07:00:00Z")+((index*39%1200)*7)+(wallet==="credits"?600:0)).toISOString()));
  entries.push(fromWallet(wallet,"before-start","2026-11-23T15:59:59.999999Z"));
  entries.push(fromWallet(wallet,"start","2026-11-23T16:00:00.000000Z"));
  entries.push(fromWallet(wallet,"end","2026-11-24T15:59:59.999999Z",
    {description:wallet==="cash" ? '充值备注，含"双引号"' : "=中文单元格公式"}));
  entries.push(fromWallet(wallet,"after-end","2026-11-24T16:00:00.000000Z"));
  entries.push(fromWallet(wallet,"micro-"+wallet,wallet==="credits" ? "2026-11-24T15:59:59.888888Z" : "2026-11-24T15:59:59.888889Z",{user_id:"removed-member"}));
  entries.push(fromWallet(wallet,"not-a-topup","2026-11-24T03:30:00.000Z",{type:"consume"}));
  tables.set(aliases[wallet],entries);
}
tables.set("users",[{id:"fixture-member",status:null,display_name:"演示会员",phone:"",email:"member@example.invalid"},
  {id:"removed-member",status:"deleted",display_name:"已删原名",phone:"private-phone",email:"removed@example.invalid"}]);
const expense = (id, created_at, index, overrides = {}) => ({
  id, created_at, user_id: "fixture-member", model_id: "合成消费-" + id, record_type: index % 2 ? "chat" : "extract",
  billing_exempt: false, cost_price: "0.25", selling_price: "1.00", profit: "0.75", credits_charged: index, cash_charged: "0.10",
  ...overrides,
});
tables.set("revenue_records", [
  ...Array.from({length:41}, (_,index) => expense(String(index).padStart(3,"0"), "2026-11-24T03:00:00.000000Z", index+1)),
  expense("before-start", "2026-11-23T15:59:59.999999Z", 1),
  expense("start", "2026-11-23T16:00:00.000000Z", 2),
  expense("end", "2026-11-24T15:59:59.999999Z", 42),
  expense("after-end", "2026-11-24T16:00:00.000000Z", 4),
  expense("billing-exempt", "2026-11-24T10:00:00.000000Z", 5, {billing_exempt:true}),
]);

function parseCsv(text) {
  const rows=[];
  let row=[], field="", inside=false;
  for(let index=0;index<text.length;index++){
    const c=text[index];
    if (c==='"') {
      if (inside && text[index+1]==='"') { field+='"';index++; }
      else inside=!inside;
    } else if (!inside && (c==="," || c==="\r" && text[index+1]==="\n")) {
      row.push(field);field="";
      if(c==="\r") { rows.push(row);row=[];index++; }
    } else field+=c;
  }
  assert.equal(inside,false);
  rows.push([...row,field]);
  return rows;
}
export { parseCsv, controls };
export async function serveRechargeFixture(url) { return after(new Request(url)); }
export async function serveConsumptionFixture(url) { return consumption(new Request(url)); }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
await main();
}

async function main() {
  assert.throws(()=>query("users").or("status.is.null,status.neq.unknown"),/Unexpected fixture OR/);
  assert.throws(()=>query("other").or("status.is.null,status.neq.deleted"),/Unexpected fixture OR/);

  const oldResponse=await before(new Request("http://local.test/api/admin/user-transactions?type=recharge&page=1&page_size=20"));
  assert.equal((await oldResponse.json()).transactions.length,40);
  controls.fail="cash_transactions";
  const hiddenFailure=await before(new Request("http://local.test/api/admin/user-transactions?type=recharge&page=1&page_size=20"));
  assert.equal(hiddenFailure.status,200);
  assert.equal((await hiddenFailure.json()).transactions.length,20);
  controls.fail=null;

  function request(params={}) {
    return after(new Request("http://local.test/api/admin/reconciliation/recharges?"+new URLSearchParams({
      view:"ledger",startDate:day,endDate:day,snapshotAt,...params,
    })));
  }


  const expected = [...tables.get("credit_transactions"), ...tables.get("cash_transactions")]
    .filter(row=>row.type!=="consume" && row.id!=="before-start" && row.id!=="after-end")
    .sort(pure.compareRechargeLedgerEntries)
    .map(row=>row.wallet+":"+row.id);
  const seenBefore=seen.length;
  const paged=await request({page:"96",pageSize:"20"});
  assert.equal(paged.status,200);
  const p96=await paged.json();
  assert.equal(p96.totalCount,expected.length);
  assert.deepEqual(p96.rows.map(row=>row.id),expected.slice(1900,1920));
  const journalStatements=seen.slice(seenBefore).filter(entry=>!entry.head && entry.responseRows && ["cash_transactions","credit_transactions"].includes(entry.table));
  assert(journalStatements.length<=25);
  assert(journalStatements.every(entry=>entry.limit<=20));
  assert(seen.some(item=>item.op==="gte" && item.value==="2026-11-23T16:00:00.000Z"));
  assert(seen.some(item=>item.op==="lt" && item.value==="2026-11-24T16:00:00.000Z"));

  const cashOnly=await (await request({category:"cash",page:"1"})).json();
  assert(cashOnly.rows.every(row=>row.category==="cash"));
  const first=await (await request({page:"1"})).json();
  const removed=first.rows.filter(row=>row.userId==="removed-member");
  assert.equal(removed.length,2);
  assert(removed.every(row=>row.userName==="历史或已删除会员" && !row.phone && !row.email));
  assert.equal(first.rows.find(row=>row.id==="cash:end").userName,"演示会员");
  assert(first.rows.findIndex(row=>row.id==="cash:micro-cash") < first.rows.findIndex(row=>row.id==="credits:micro-credits"));
  const last=await (await request({page:String(Math.ceil(expected.length/20))})).json();
  assert.deepEqual(last.rows.map(row=>row.id),expected.slice((Math.ceil(expected.length/20)-1)*20));
  assert(last.rows.some(row=>row.id==="credits:start") && last.rows.some(row=>row.id==="cash:start"));
  const file=await request({format:"csv"});
  assert.equal(file.status,200);
  assert.equal(file.headers.get("content-type"),"text/csv; charset=utf-8");
  const bytes=Buffer.from(await file.arrayBuffer());
  assert.equal(bytes.subarray(0,3).toString("hex"),"efbbbf");
  const [header,...csv]=parseCsv(bytes.subarray(3).toString("utf8"));
  assert.equal(header[1],"时间（北京时间）");
  assert.deepEqual(csv.map(row=>row[0]),expected);
  for (const wallet of ["cash","credits"]) {
    const rows=csv.filter(row=>row[0].startsWith(wallet+":"));
    const sum=rows.reduce((total,row)=>total+Math.round(Number(row[6])*100),0);
    assert.equal(sum,1273*(wallet==="cash"?1970:2500));
    assert.deepEqual(rows.find(row=>row[0]===wallet+":micro-"+wallet).slice(2,5),["历史或已删除会员","",""]);
  }
  assert.doesNotMatch(bytes.toString("utf8"),/已删原名|private-phone|removed@example/);
  assert.equal(csv.find(row=>row[0]==="cash:end")[8],'充值备注，含"双引号"');
  assert.equal(csv.find(row=>row[0]==="credits:end")[8],"'=中文单元格公式");
  assert.equal(csv[0][1],first.rows[0].displayAt);
  assert.match(csv[0][1],/23:59:59/u);
  assert.equal(new Set(csv.map(row=>row[0])).size,expected.length);
  assert(authRequests.some(record=>record.permission==="billing.view" && !record.stepUp));
  assert(authRequests.some(record=>record.permission==="billing.export" && record.stepUp));

  controls.unlocked=false;
  assert.equal((await request({format:"csv"})).status,403);
  controls.unlocked=true;
  controls.export=false;
  assert.equal((await request({format:"csv"})).status,403);
  assert.equal((await request({})).status,200);
  controls.export=true;
  controls.view=false;
  assert.equal((await request({})).status,403);
  controls.view=true;
  for (const invalid of [{startDate:"2026-02-31"},{startDate:"2026-11-25"},{category:"amplify"},{page:"2junk"},{snapshotAt:"bad"}]) {
    assert.equal((await request(invalid)).status,400);
  }
  controls.fail="cash_transactions";
  assert.equal((await request({})).status,503);
  assert.equal((await request({format:"csv"})).status,503);
  assert.equal((await request({view:"complete",format:"csv"})).status,503);
  controls.fail=null;
  const beforeNewRows=await (await request({startDate:"",endDate:"",page:"1"})).json();
  tables.get("cash_transactions").push(fromWallet("cash","late","2026-11-25T00:00:00.000001Z"));
  assert(beforeNewRows.totalCount > 2_500);
  const stable=await (await request({startDate:"",endDate:"",page:"1"})).json();
  assert.deepEqual(stable,beforeNewRows);

  const consume = (params = {}) => serveConsumptionFixture("http://local.test/api/admin/revenue?" + new URLSearchParams({
    period:"detail", page:"1", page_size:"20", start_date:day, end_date:day, ...params,
  }));
  const consume1 = await (await consume()).json();
  const consume2 = await (await consume({page:"2"})).json();
  assert.equal(consume1.totalCount,43);
  assert.equal(consume1.records[0].id,"end");
  assert.equal(consume1.records[1].id,"040");
  assert.equal(consume2.records[0].id,"021");
  assert.equal(new Set([...consume1.records,...consume2.records].map(item=>item.id)).size,40);
  assert.equal((await consume({start_date:"2026-02-31"})).status,400);
  assert.equal((await consume({page:"2x"})).status,400);
  assert.equal((await consume()).headers.get("cache-control"),"private, no-store");

  console.log(JSON.stringify({ previousPageRows:40, previousOneSourceFailureStatus:200, verifiedFixtureRows:expected.length, deepPage:96,
    deepPageTableReads:journalStatements.length, sourcePageAtMost:20, crossWalletMicros:true, csvAndJsonGlobalScope:true,
    utf8Bom:true, chineseQuotes:true, formulaMitigation:true, billingExportAndUnlock:true, consumptionBoundaryRows:consume1.totalCount, realPII:false,
    databaseWrites:0, externalRequests:0, ranAt:new Date().toISOString() }));
}
