import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {checkPublicDelivery} from './public-delivery.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'public-delivery-test-'));
function put(p,value){
 const full=path.join(dir,p);
 fs.mkdirSync(path.dirname(full),{recursive:true});
 fs.writeFileSync(full,typeof value==='string'?value:JSON.stringify(value));
}
try{
 const original=['public/robots.txt','public/version.json'];
 const policy={source:{maxFileBytes:2048,publicSourcePaths:original,requiredBuildPaths:original},runtime:{mutablePaths:['public/uploads'],secretPaths:[]},assets:{manifest:'deploy/manifests/assets.json',externalRoots:['public/product-assets'],forbiddenPublicRoots:[]}};
 put('deploy/policies/release-policy.json',policy);
 put('deploy/manifests/public-code-track.v1.txt','robots.txt\n');
 put('deploy/manifests/public-local-only.v1.json',{files:[]});
 put(policy.assets.manifest,{files:[{path:'public/product-assets/scene.webp'}]});
 for(const p of original)put(p,'sample');
 put('src/demo.ts','const background="/product-assets/scene.webp";');
 put('public/uploads/private.png','private');
 put('public/commerce/new/demo.webp','image');
 assert.throws(()=>checkPublicDelivery(dir),/missing from candidate/);
 assert.equal(checkPublicDelivery(dir,{write:true}).added,1);
 assert.equal(checkPublicDelivery(dir,{write:true}).added,0);
 assert.equal(checkPublicDelivery(dir).code,3);
 put('src/demo.ts','const hero="/other/missing.webp";');
 assert.throws(()=>checkPublicDelivery(dir),/other\/missing.webp/);
 put('src/demo.ts','const hero="/commerce/new/demo.webp";');
 put('public/commerce/my-secret.pem','private');
 assert.throws(()=>checkPublicDelivery(dir,{write:true}),/my-secret.pem/);
 fs.unlinkSync(path.join(dir,'public/commerce/my-secret.pem'));
 fs.unlinkSync(path.join(dir,'public/commerce/new/demo.webp'));
 assert.throws(()=>checkPublicDelivery(dir,{write:true}),/missing required file/);
 console.log("PASS public delivery: additions, idempotence, runtime exclusions, absent URL, unknown file and removed resource");
}finally{
 if(path.dirname(dir)===os.tmpdir()&&path.basename(dir).startsWith('public-delivery-test-'))fs.rmSync(dir,{recursive:true});
}
