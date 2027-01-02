import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {verifyBridgeEnvelope,bridgePermissions,bridgeRange,bridgeCsv} from '../src/lib/feishu-bridge-protocol';
const keys=generateKeyPairSync('ed25519');
const pub=keys.publicKey.export({format:'pem',type:'spki'}).toString();
const now=Date.now();
const body={v:1,kind:'command',tenant:'tenant-contract',actor:'on_contractuser123',nonce:randomUUID(),issuedAt:now,expiresAt:now+100000,operation:'query',args:{dataset:'members'}};
const make=(b:unknown,key=keys.privateKey)=>{const bytes=Buffer.from(JSON.stringify(b));return bytes.toString('base64url')+'.'+sign(null,bytes,key).toString('base64url');};
let checks=0;
assert.equal(verifyBridgeEnvelope(make(body),pub,body.tenant,now).actor,body.actor);checks++;
for(const wrong of [{...body,tenant:'other'},{...body,expiresAt:now-1},{...body,issuedAt:now+60000},{...body,expiresAt:now+121000},{...body,nonce:'bad'},{...body,actor:'administrator'}]){assert.throws(()=>verifyBridgeEnvelope(make(wrong),pub,body.tenant,now));checks++;}
const alien=generateKeyPairSync('ed25519');assert.throws(()=>verifyBridgeEnvelope(make(body,alien.privateKey),pub,body.tenant,now));checks++;
assert.throws(()=>verifyBridgeEnvelope(make({...body,operation:'export'}).replace(/.$/,'!'),pub,body.tenant,now));checks++;
assert.deepEqual(bridgePermissions('members'),['members.view']);checks++;
assert.deepEqual(bridgePermissions('revenue',true),['members.view','billing.view','billing.export']);checks++;
assert.throws(()=>bridgePermissions('arbitrary' as any));checks++;
assert.deepEqual(bridgeRange('2027-01-01','2027-01-31'),{start:'2027-01-01',end:'2027-01-31'});checks++;
for(const range of [['2027-02-30','2027-03-01'],['2027-02-01','2027-01-01'],['2025-01-01','2027-01-01']]){assert.throws(()=>bridgeRange(...range as [string,string]));checks++;}
const csv=bridgeCsv([{name:'=HYPERLINK("evil")',amount:-3.12},{name:'\t+cmd',amount:null},{name:'ordinary, quoted "text"',amount:0}],['name','amount']);
assert.ok(csv.startsWith('\uFEFF'));assert.match(csv,/'=HYPERLINK/);assert.match(csv,/'\t\+cmd/);assert.match(csv,/"-3.12"/);assert.match(csv,/"ordinary, quoted ""text"""/);checks+=5;
console.log(JSON.stringify({ok:true,checks,scope:'Signed protocol, exact tenant/actor, expiry, range, independent permissions and CSV injection defense',networkCalls:0,databaseWrites:0}));
