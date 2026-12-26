import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {commerceFfmpegExecutable} from '../src/commerce/server/commerce-ffmpeg';

const src='src/commerce/server/';
const resolver=ts.transpileModule(readFileSync(src+'commerce-ffmpeg.ts','utf8'),{
 compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:false},
}).outputText;
for(const platform of ['linux','win32']){
 const paths=platform==='win32'?path.win32:path.posix;
 const binary=platform==='win32'?'ffmpeg.exe':'ffmpeg';
 const present=new Set<string>(),env:Record<string,string>={};
 const packaged=paths.resolve('runtime-tools',binary),legacy=paths.join('data','bin','ffmpeg.exe');
 const local=paths.resolve('node_modules/ffmpeg-static',binary);
 const modules:Record<string,unknown>={
  'node:path':{default:paths},'node:fs':{existsSync:(file:string)=>present.has(file)},'./store':{runtimeDir:()=>'data'},
 };
 const api={} as typeof import('../src/commerce/server/commerce-ffmpeg');
 runInNewContext(resolver,{exports:api,require:(name:string)=>modules[name],process:{platform,env}});
 assert.equal(api.commerceFfmpegExecutable(),'ffmpeg');
 for(const p of [local,legacy,packaged]){
  present.add(p);assert.equal(api.commerceFfmpegExecutable(),p);
 }
 env.COMMERCE_FFMPEG_PATH='override';
 assert.equal(api.commerceFfmpegExecutable(),'override');
}
for(const file of ['media-tools','frame-extraction-media','creative-video-evidence']){
 const source=readFileSync(src+file+'.ts','utf8');
 assert.match(source,/commerceFfmpegExecutable\(\)/);
 assert.doesNotMatch(source,/COMMERCE_FFMPEG_PATH|from 'ffmpeg-static'/);
}
const root=process.cwd();
const check=(binary:string)=>{
 const result=spawnSync(binary,['-version'],{cwd:path.join(root,'scripts'),encoding:'utf8',windowsHide:true,timeout:10000});
 assert.equal(result.status,0,String(result.error||result.stderr));
 assert.match(result.stdout,/^ffmpeg version /);
};
check(commerceFfmpegExecutable());
const standalone=path.resolve('.next/standalone');
const packed=path.join(standalone,'runtime-tools',process.platform==='win32'?'ffmpeg.exe':'ffmpeg');
if(existsSync(packed)&&!process.env.COMMERCE_FFMPEG_PATH?.trim()){
 try{
  process.chdir(standalone);
  assert.equal(commerceFfmpegExecutable(),packed);
  check(commerceFfmpegExecutable());
 }finally{process.chdir(root);}
}
console.log(JSON.stringify({passed:true,platforms:2,consumers:3,executable:true,packagedPresent:existsSync(packed)}));
