import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const page=readFileSync('src/app/digital-human/page.tsx','utf8');
const wallet=readFileSync('src/commerce/components/commerce-agent/commerce-wallet.tsx','utf8');
function evaluate(source:string){
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const exports:Record<string,unknown>={};
  runInNewContext(js,{exports,require:()=>({})});
  return exports;
}
const fn=ts.createSourceFile('page.tsx',page,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX).statements.find(
  node=>ts.isFunctionDeclaration(node)&&node.name?.text==='digitalHumanCashDecision');
assert.ok(fn);
type Wallet=import('../src/commerce/components/commerce-agent/commerce-wallet').CommerceCash;
const notice=evaluate(wallet).cashQuoteNotice as (value?:Wallet|null,price?:number)=>{insufficient:boolean;notice:string};
const decide=evaluate('export '+fn.getText()).digitalHumanCashDecision as (
  userId:string,active:boolean,snapshot:Wallet|null|undefined,quote:unknown
)=>{blocked:boolean;checking:boolean;insufficient:boolean;notice:string;cash:Wallet|null};
const owner='test-user';
const held={userId:owner,cashCents:609,heldCents:600,availableCents:9};
const available={...held,heldCents:0,availableCents:609};
function quote(cash?:Wallet|null,price=0.82){
  const summary=notice(cash,price);
  return {...summary,checking:cash===undefined,cash:cash||null,blocked:cash===undefined||summary.insufficient};
}
const refused=decide(owner,true,held,quote(held));
assert.ok(refused.blocked&&refused.insufficient);
for(const amount of ['¥6.09','¥6.00','¥0.09','¥0.73'])assert.ok(refused.notice.includes(amount));
assert.ok(!decide(owner,true,held,quote(held,0.09)).blocked);
assert.ok(!decide(owner,true,available,quote(available)).blocked);
assert.ok(decide(owner,true,held,quote(available)).blocked);
assert.ok(decide(owner,true,available,quote()).checking);
assert.ok(decide(owner,true,null,quote(null)).blocked);
const wrong=decide('different-account',true,available,quote(available));
assert.ok(wrong.blocked&&!wrong.notice.includes('6.09')&&!wrong.cash);
assert.ok(!decide(owner,false,held,quote(held)).blocked);
assert.match(page,/useCommerceWallet\(commerce\?userId:undefined\)/);
assert.match(page,/const cashKey=commerce&&estimateAvailable&&!pending[\s\S]*?JSON.stringify\(\[userId,[^\n]*person\?\.id,audio\?\.id,[^\n]*price\]/);
assert.match(page,/async function submit\(\)[\s\S]*?cashDecision\.blocked[\s\S]*?return;[\s\S]*?locked\.current = true/);
assert.match(page,/className=\{styles\.generateButton\} disabled=\{[^\n]*cashDecision\.blocked/);
assert.match(page,/onClick=\{refreshWallet\}>刷新余额/);
assert.match(page,/<QuoteCashNotice state=\{cashDecision\}/);
console.log('Digital-human Commerce cash passed: reserved, gap, exact funds, refreshed, stale, mismatched account, pending and independent workspace.');
