// Local-only supplement for the current checkout. Never includes environments,
// operational data, accounts, user assets, compiled bundles or model weights.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {zipSync,unzipSync} from 'fflate';
import {LOCAL_PREVIEW_DATA_ROOT} from './start-local-data-preview.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const slash=s=>s.replaceAll('\\','/');
const rel=p=>slash(path.relative(root,p));
const read=f=>fs.readFileSync(path.join(root,f));
const sha=b=>createHash('sha256').update(b).digest('hex');
const git=(...args)=>execFileSync('git',['--no-optional-locks','-c','core.quotepath=false','-c','core.safecrlf=false',...args],{cwd:root,encoding:'utf8',maxBuffer:32*1024*1024,windowsHide:true});
const tracked=new Set(git('ls-files','-z').split('\0').filter(Boolean));
const changed=new Set(git('diff','HEAD','--name-only','-z').split('\0').filter(Boolean));
const version=JSON.parse(read('public/version.json')).sourceVersion;
const entries=new Map(), failures=new Set();
function add(f,kind='shared'){
  const full=path.resolve(root,f);
  const key=rel(full);
  if(entries.has(key))return;
  if(!key||key.startsWith('../')||path.isAbsolute(key)||/(?:^|\/)(?:\.env[^/]*|\.git|node_modules|dist|\.next|uploads|\.runtime|\.codex[^/]*)(?:\/|$)/i.test(key)||/\.(?:log|sqlite|key|pfx|pem|bak|tmp)$/i.test(key))throw Error('Forbidden path '+key);
  if(!fs.existsSync(full)){failures.add(key);return;}
  assert.equal(rel(fs.realpathSync(full)),key,'Linked file '+key);
  assert.ok(fs.statSync(full).isFile(),key);
  entries.set(key,kind);
}
function tree(dir,filter,kind){
  const abs=path.join(root,dir);
  if(!fs.existsSync(abs)){failures.add(dir);return;}
  for(const item of fs.readdirSync(abs,{withFileTypes:true})){
    if(/^(?:node_modules|\.next|\.git|\.runtime|dist|\.codex[^/]*|__pycache__|uploads)$/.test(item.name))continue;
    const file=dir+'/'+item.name;
    if(item.isDirectory())tree(file,filter,kind);
    else if(filter.test(item.name))add(file,kind);
  }
}
const code=/\.(?:[cm]?[jt]sx?|css|json|py|md|txt|d\.ts)$/;
for(const dir of ['src/commerce','src/commerce-v2','src/features/commerce-studio','src/app/commerce','src/app/commerce-agent','src/app/api/commerce','src/app/api/commerce-billing-gateway','src/app/api/commerce-model-gateway','src/app/api/admin/commerce','src/app/api/media-history/commerce'])tree(dir,code,'commerce');
for(const folder of ['commerce-captions','commerce-documents','commerce-pptx','commerce-remotion'])tree('integrations/'+folder,code,'integration');
for(const dir of ['src/app/api/video/models','src/app/api/cover-models','src/app/api/llm-models','src/app/api/admin/workspace-models','src/app/api/admin/workspace-model-releases','src/app/api/admin/model-pool-releases'])tree(dir,code,'shared');
for(const f of ['src/proxy.ts','src/instrumentation.ts','src/lib/media-queue-worker-runtime.ts','src/app/layout.tsx','src/lib/available-cash-for-charge.ts','src/lib/billing.ts','src/lib/revenue.ts','src/lib/video-secure-skill-h3-reference.ts','src/lib/video-secure-skill-wan3-dashscope.ts'])add(f);
for(const dir of ['public/commerce','public/commerce-video-families','public/model-brands'])tree(dir,/\.(?:docx|jpe?g|svg|png|mp4|webm|webp|gif|ico|avif|mp3)$/i,'public');
tree('supabase/migrations',/(?:commerce|wallet_operations|workspace_model|platform_configuration|model_pool_config|atomic_wallet).*\.sql$/,'migration');
for(const f of ['package.json','tsconfig.json','pnpm-lock.yaml','pnpm-workspace.yaml','next.config.ts','public/version.json','scripts/prepare-next-standalone-assets.mjs','scripts/run-start.mjs','scripts/start-local-data-preview.mjs','scripts/run-build.mjs','scripts/local-build-fingerprint.mjs','scripts/commerce-release-snapshot.ts','scripts/verify-commerce-local-inventory.mjs','scripts/configure-commerce-happywan-local.mjs'])add(f,'support');
tree('scripts',/^verify-commerce-.*\.ts$/,'checks');
const compiler={moduleResolution:ts.ModuleResolutionKind.Bundler,allowJs:true,baseUrl:root,resolveJsonModule:true,paths:{'@/*':['src/*']}};
const host=ts.createModuleResolutionCache(root,s=>s,compiler);
// Follow transitive source imports, including lazy modules, CSS and shared
// workspace services. Installed packages remain pinned by the lockfile.
for(const [f,kind] of entries){
  if(!/\.(?:[cm]?[jt]sx?|css)$/.test(f))continue;
  const text=read(f).toString('utf8'),abs=path.join(root,f);
  const specs=new Set();
  if(f.endsWith('.css')){
    for(const [,s] of text.matchAll(/@import\s*(?:url\(\s*)?['"]([^'"]+)['"]/g))specs.add(s);
  }else{
    function visit(node){
      if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier)specs.add(node.moduleSpecifier.text);
      if(ts.isCallExpression(node)&&(node.expression.kind===ts.SyntaxKind.ImportKeyword||(ts.isIdentifier(node.expression)&&node.expression.text==='require'))&&node.arguments[0]&&ts.isStringLiteralLike(node.arguments[0]))specs.add(node.arguments[0].text);
      if(ts.isImportTypeNode(node)&&ts.isLiteralTypeNode(node.argument)&&ts.isStringLiteralLike(node.argument.literal))specs.add(node.argument.literal.text);
      ts.forEachChild(node,visit);
    }
    visit(ts.createSourceFile(abs,text,ts.ScriptTarget.Latest));
  }
  for(const spec of specs){
    if(!/^(?:\.{1,2}\/|@\/)/.test(spec)||spec.includes('?'))continue;
    const resolved=ts.resolveModuleName(spec,abs,compiler,ts.sys,host).resolvedModule;
    const p=resolved?.resolvedFileName??(spec.startsWith('@/')?path.resolve(root,'src',spec.slice(2)):path.resolve(path.dirname(abs),spec));
    const target=rel(p);
    if(target.includes('node_modules/'))continue;
    if(!fs.existsSync(p)||!fs.statSync(p).isFile()){failures.add(f+' -> '+spec);continue;}
    add(target,kind==='checks'?'checks':'shared');
  }
  if(kind==='commerce')for(const [,asset] of text.matchAll(/['"(](\/(?:brand|voice-studio|model-brands|commerce(?:-video-families)?)\/[\w./-]+\.(?:png|jpg|svg|webp|mp4|webm|docx))(?=[?'"#)])/g))add('public'+asset,'public');
}
const runtime=path.join(LOCAL_PREVIEW_DATA_ROOT,'preview-runtime');
const dependencies={};
for(const key of ['commerce-discovery/catalog.json','commerce-agent/member-cast/v2/manifest.json','commerce-agent/speech-models/whisper-base','commerce-agent/speech-models/reference-audio/yamnet.tflite','commerce-agent/document-venv','commerce-agent/render-engine']){
  dependencies[key]=fs.existsSync(path.join(runtime,key));
  if(!dependencies[key])failures.add(key);
}
const cases=fs.readFileSync(path.join(runtime,'commerce-discovery/catalog.json'),'utf8').replace(/^\uFEFF/,'');
const media=new Set([...cases.matchAll(/\/commerce\/discovery\/media\/([a-f0-9]{64}\.\w+)/g)].map(m=>m[1]));
for(const file of media){
  const full=path.join(runtime,'commerce-discovery/media',file);
  if(!fs.existsSync(full)||!fs.statSync(full).size)failures.add('case media '+file);
}
const portraits=JSON.parse(fs.readFileSync(path.join(runtime,'commerce-agent/member-cast/v2/manifest.json'),'utf8').replace(/^\uFEFF/,'')).portraits;
for(const portrait of portraits)for(const [ext,spec] of [['webp',portrait],['mp4',portrait.preview],['wav',portrait.voice]]){
  if(!spec)continue;
  const name=portrait.code+'.'+ext;
  assert.match(name,/^\d+\.(webp|mp4|wav)$/);
  const full=path.join(runtime,'commerce-agent/member-cast/v2',name);
  if(!fs.existsSync(full)||fs.statSync(full).size!==spec.size||sha(fs.readFileSync(full))!==spec.sha256)failures.add('role media '+name);
}
const files=[],body=Object.create(null);
for(const [f,kind] of [...entries].sort(([a],[b])=>a.localeCompare(b,'en'))){
  const bytes=read(f);
  if(kind!=='public'&&/(?:-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|\b(?:sk|ghp|github_pat)[-_][a-zA-Z0-9_-]{32,}|(?:postgres(?:ql)?|mysql):\/\/[^@\s/]+:[^@\s/]+@[^@\s/]+)/.test(bytes.toString('utf8')))failures.add('needs redaction review '+f);
  files.push({path:f,kind,size:bytes.length,sha256:sha(bytes),state:!tracked.has(f)?'untracked':changed.has(f)?'changed':'tracked'});
  body[f]=bytes;
}
const metadata={version,base:git('rev-parse','HEAD').trim(),groups:Object.fromEntries([...new Set(files.map(e=>e.kind))].map(k=>[k,files.filter(f=>f.kind===k).length])),files:files.length,untracked:files.filter(e=>e.state==='untracked').length,cases:JSON.parse(cases).items.length,caseMedia:media.size,portraits:portraits.length};
console.log(JSON.stringify({...metadata,issues:failures.size}));
if(failures.size){console.error([...failures].slice(0,25).join('\n'));process.exitCode=1;}
else if(process.argv[2]==='--archive'){
  const dir=fs.realpathSync(process.argv[3]),logs=fs.realpathSync(path.resolve(root,'../运行日志'));
  assert.ok(dir.startsWith(logs+path.sep),'Choose a local log subdirectory');
  const index=JSON.stringify({...metadata,dependencies,entries:files},null,2);
  body['inventory.json']=Buffer.from(index);
  const dest=path.join(dir,'commerce-source-'+version+'.zip');
  fs.writeFileSync(dest,zipSync(body,{level:1}),{flag:'wx'});
  const saved=fs.readFileSync(dest),unpacked=unzipSync(saved);
  assert.equal(Object.keys(unpacked).length,files.length+1);
  assert.equal(sha(unpacked['inventory.json']),sha(index));
  for(const file of files)assert.equal(sha(unpacked[file.path]),file.sha256,file.path);
  fs.writeFileSync(path.join(dir,'inventory.json'),index,{flag:'wx'});
  console.log(JSON.stringify({verified:files.length,bytes:saved.length,sha256:sha(saved)}));
}
