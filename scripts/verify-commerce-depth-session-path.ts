import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {depthSessionPath,depthInitialSelection} from '../src/commerce/shared/depth-session-path';
const base='http://127.0.0.1:5000/commerce/toolbox/depth-video-clone';
const id=randomUUID(),changed=randomUUID();
for(const elements of [false,true]){
 const m=elements?'mode=elements&':'';
 const path='/commerce/toolbox/depth-video-clone?'+m+'from=home&session='+id+'#top';
 const source=base+'?'+m+'from=home&choose=1&pickSource=1#top';
 assert.equal(depthSessionPath(source,id,elements),path);
 assert.equal(depthSessionPath(source,id,!elements),undefined);
 assert.equal(depthSessionPath(source,'not-a-session',elements),undefined);
 assert.equal(depthSessionPath('http://127.0.0.1:5000'+path,id,elements),undefined);
 assert.equal(depthSessionPath('http://127.0.0.1:5000'+path,changed,elements),path.replace(id,changed));
}
assert.equal(depthSessionPath(base.replace('depth-video-clone','video-generation'),id,false),undefined);
for(const method of ['shots','original'] as const){
 const link=base+'?mode='+method+'&choose=1';
 assert.equal(depthSessionPath(link,id,false,method),'/commerce/toolbox/depth-video-clone?mode='+method+'&session='+id);
 assert.equal(depthSessionPath(link,id,false),undefined);
 assert.equal(depthSessionPath(link,id,true),undefined);
}
const jobs=[{id},{id:changed}];
assert.equal(depthInitialSelection({jobs},false),id);
assert.equal(depthInitialSelection({jobs},true),'editing');
assert.equal(depthInitialSelection({jobs:[]},false),'editing');
assert.equal(depthInitialSelection({jobs,activeJobId:changed},true),changed);
assert.equal(depthInitialSelection({jobs:[],activeJobId:changed,activeJob:{id:changed}},false),changed);
assert.equal(depthInitialSelection({jobs:[],activeJobId:changed,activeJob:{id}},false),'editing');
console.log('Depth reload paths and original job selection passed');
